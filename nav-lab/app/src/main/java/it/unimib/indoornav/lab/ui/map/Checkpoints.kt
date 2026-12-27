package it.unimib.indoornav.lab.ui.map

import android.content.Context
import it.unimib.indoornav.lab.format.CsvCodec
import it.unimib.indoornav.lab.sync.writeAtomic
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File
import java.util.Locale

/** A taped cross on the floor, in the plan frame. [measured] is false until moved to its laser-measured spot. */
@Serializable
data class Checkpoint(
    val id: String,
    val building: String,
    val floor: String,
    val x: Double,
    val y: Double,
    val description: String = "",
    val temporary: Boolean = false,
    val measured: Boolean = false,
    /** Its id on the Lab server; null while the phone keeps its own list. */
    val itemId: String? = null,
) {
    /** Tells apart two crosses that were given the same name. */
    val key: String get() = itemId ?: id
}

/**
 * The checkpoints of the test routes, kept in filesDir/checkpoints.json and mirrored to
 * `checkpoints.csv` (labtools' `id,floor,x,y,description,temporary`) in the survey folder.
 * Until moved on the map they sit at the planned spots of visit 2. Once paired with the Lab server the
 * list is the server's, and the planned ones are no longer added.
 */
class CheckpointStore(context: Context, private val csvDir: () -> File) {
    private val file = File(context.filesDir, "checkpoints.json")
    private val json = Json { ignoreUnknownKeys = true; prettyPrint = true }

    private val _checkpoints = MutableStateFlow(load())
    val checkpoints: StateFlow<List<Checkpoint>> = _checkpoints.asStateFlow()

    /** Told of every checkpoint moved on this phone, before it is moved, so that the Lab server gets it. */
    @Volatile
    var onMove: ((Checkpoint, Double, Double) -> Unit)? = null

    private fun load(): List<Checkpoint> {
        val saved = runCatching { json.decodeFromString<List<Checkpoint>>(file.readText()) }.getOrNull().orEmpty()
        if (saved.any { it.itemId != null }) return saved
        val savedIds = saved.map { it.id }.toSet()
        return saved + PLANNED_U14.filter { it.id !in savedIds }
    }

    @Synchronized
    fun move(key: String, x: Double, y: Double) {
        _checkpoints.value.firstOrNull { it.key == key }?.let { onMove?.invoke(it, x, y) }
        _checkpoints.value = _checkpoints.value.map { if (it.key == key) it.copy(x = x, y = y, measured = true) else it }
        persist()
    }

    /** Puts the Lab server's list of a building in place. */
    @Synchronized
    fun replaceShared(building: String, shared: List<Checkpoint>) {
        val next = shared + _checkpoints.value.filter { it.building != building }
        if (next == _checkpoints.value) return
        _checkpoints.value = next
        persist()
    }

    /** Copies the list aside, next to where it is kept. */
    @Synchronized
    fun backUp(name: String) =
        File(file.parentFile, "checkpoints.$name.json").writeText(json.encodeToString(_checkpoints.value))

    private fun persist() {
        val list = _checkpoints.value
        runCatching {
            file.writeAtomic(json.encodeToString(list))
            val csv = buildString {
                appendLine("id,floor,x,y,description,temporary")
                list.forEach { cp ->
                    appendLine(
                        CsvCodec.formatRow(
                            cp.id,
                            cp.floor,
                            "%.3f".format(Locale.US, cp.x),
                            "%.3f".format(Locale.US, cp.y),
                            if (cp.measured) cp.description else "${cp.description} (planned, not measured)".trim(),
                            if (cp.temporary) 1 else 0,
                        ),
                    )
                }
            }
            File(csvDir().apply { mkdirs() }, "checkpoints.csv").writeText(csv)
        }
    }

    companion object {
        // Visit 2: every 5 m on the corridor centreline (y 7.0) from x 5 to 45, T1 for the U-turn after
        // CP3, the main staircase (ST, floors T/1/2) and the spot outside the lift next to it (LF).
        // CP0-CP8 and T1 were taped exactly at these spots on visit 2, so they count as measured.
        // Visit 5: CP9 and CP10 carry floor 1's line on to the main staircase, Q0-Q10 sit right above
        // CP0-CP10 on floor 2, and SA-SD follow the stairs up: bottom, first corner, second corner, top.
        val PLANNED_U14: List<Checkpoint> =
            (0..8).map { Checkpoint("CP$it", "U14", "1", 5.0 + 5.0 * it, 7.0, "corridor centreline", measured = true) } +
                Checkpoint("T1", "U14", "1", 23.0, 7.0, "U-turn point", temporary = true, measured = true) +
                listOf("T", "1", "2").mapIndexed { i, f -> Checkpoint("ST$i", "U14", f, 64.4, 11.0, "main staircase") } +
                listOf("T", "1", "2").mapIndexed { i, f -> Checkpoint("LF$i", "U14", f, 62.8, 8.3, "outside the lift") } +
                (9..10).map { Checkpoint("CP$it", "U14", "1", 5.0 + 5.0 * it, 7.0, "corridor centreline") } +
                (0..10).map { Checkpoint("Q$it", "U14", "2", 5.0 + 5.0 * it, 7.0, "floor 2 corridor, above CP$it") } +
                listOf(
                    Checkpoint("SA", "U14", "1", 61.0, 7.5, "stairs up, bottom"),
                    Checkpoint("SB", "U14", "1", 61.0, 11.4, "stairs up, first corner"),
                    Checkpoint("SC", "U14", "2", 64.35, 11.4, "stairs up, second corner"),
                    Checkpoint("SD", "U14", "2", 64.35, 7.7, "stairs up, top"),
                )
    }
}
