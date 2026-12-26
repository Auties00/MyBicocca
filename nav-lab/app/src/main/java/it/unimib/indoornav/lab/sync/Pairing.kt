package it.unimib.indoornav.lab.sync

import it.unimib.indoornav.lab.inventory.SavedBeaconEntry
import it.unimib.indoornav.lab.ui.map.Checkpoint
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.text.DateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.abs

/** One thing the phone and the server disagree on when they first meet, and whose version to keep. */
data class Difference(
    val key: String,
    val name: String,
    /** What differs; empty if the server doesn't have it at all. */
    val fields: List<FieldDifference> = emptyList(),
    val note: String? = null,
    val keepPhone: Boolean,
) {
    val onlyOnPhone: Boolean get() = fields.isEmpty()
}

data class FieldDifference(val label: String, val phone: String, val server: String)

/** What the first pairing would do, for the user to go through before anything is changed. */
data class Comparison(
    val same: Int,
    val differences: List<Difference>,
    /** Names of what the phone is about to get. */
    val onlyOnServer: List<String>,
)

/** The outcome: what to send, and the server's id of each beacon the phone knew under another. */
data class PairingPlan(val edits: List<Edit>, val ids: Map<String, String>)

/**
 * Compares a phone's own list with the server's. A beacon is the same one if the ids match, or else if
 * its broadcast ID, address or label points at one free beacon and no other: each phone made up its own ids.
 */
class Pairing(
    server: Snapshot,
    private val beacons: List<SavedBeaconEntry>,
    private val checkpoints: List<Checkpoint>,
    private val planned: List<Checkpoint>,
) {
    private val serverBeacons = server.items.filter { it.kind == Kinds.BEACON && !it.deleted }.associate { it.id to it.fields }
    private val serverCheckpoints = server.items.filter { it.kind == Kinds.CHECKPOINT && !it.deleted }.associate { it.id to it.fields }
    private val matches: Map<String, String> = matchBeacons()

    fun compare(): Comparison {
        var same = 0
        val differences = mutableListOf<Difference>()
        for (e in beacons) {
            val fields = matches[e.id]?.let(serverBeacons::getValue)
            if (fields == null) {
                val twins = serverBeacons.values.filter { sharesId(it, e) }.mapNotNull { it["label"].string() }
                differences += Difference(
                    key = e.id,
                    name = e.label.ifBlank { e.alphanumericCode }.ifBlank { e.canonicalKey },
                    note = if (twins.isEmpty()) null else "The server has ${twins.joinToString()} with the same ID",
                    keepPhone = twins.isEmpty(),
                )
                continue
            }
            val asked = contested(e, fields)
            if (asked.isEmpty()) {
                same++
            } else {
                differences += Difference(
                    key = e.id,
                    name = fields["label"].string().orEmpty(),
                    fields = asked.map { (key, value) -> FieldDifference(BeaconFields.LABELS.getValue(key), shown(key, value), shown(key, fields[key])) },
                    keepPhone = false,
                )
            }
        }
        for (cp in checkpoints) {
            val fields = serverCheckpoint(cp)?.let(serverCheckpoints::getValue)
            when {
                cp.unchanged() -> if (fields != null) same++
                fields == null -> differences += Difference(CHECKPOINT + cp.id, cp.id, keepPhone = true)
                sameSpot(cp, fields) -> same++
                else -> differences += Difference(
                    key = CHECKPOINT + cp.id,
                    name = cp.id,
                    fields = listOf(FieldDifference("Position", spot(cp.floor, cp.x, cp.y), spot(fields["floor"].string(), fields["x"].number(), fields["y"].number()))),
                    keepPhone = false,
                )
            }
        }
        val known = matches.values.toSet()
        val onPhone = checkpoints.mapNotNull(::serverCheckpoint).toSet()
        val onlyOnServer = serverBeacons.filterKeys { it !in known }.values.mapNotNull { it["label"].string() } +
            serverCheckpoints.filterKeys { it !in onPhone }.values.mapNotNull { it["name"].string() }
        return Comparison(same, differences, onlyOnServer)
    }

    /** [keepPhone] holds the keys of the differences where the phone's version wins. */
    fun plan(keepPhone: Set<String>): PairingPlan {
        val edits = mutableListOf<Edit>()
        for (e in beacons) {
            val id = matches[e.id]
            if (id == null) {
                if (e.id in keepPhone) edits += Edit.set(Kinds.BEACON, e.id, BeaconFields.created(e))
                continue
            }
            val fields = serverBeacons.getValue(id)
            val mine = BeaconFields.of(e)
            val blanks = BeaconFields.LABELS.keys.filter { fields[it] == null && filled(mine[it]) }.associateWith(mine::getValue)
            val chosen = if (e.id in keepPhone) contested(e, fields) else emptyMap()
            val set = BeaconFields.placed(JsonObject(blanks + chosen + BeaconFields.heard(fields, e)), fields["status"].string())
            if (set.isNotEmpty()) edits += Edit.set(Kinds.BEACON, id, set)
        }
        for (cp in checkpoints) {
            if (CHECKPOINT + cp.id !in keepPhone) continue
            val id = serverCheckpoint(cp)
            edits += if (id == null) {
                Edit.set(Kinds.CHECKPOINT, java.util.UUID.randomUUID().toString(), CheckpointFields.created(cp))
            } else {
                Edit.set(Kinds.CHECKPOINT, id, CheckpointFields.moved(cp.floor, cp.x, cp.y))
            }
        }
        return PairingPlan(edits, matches)
    }

    private fun matchBeacons(): Map<String, String> {
        val found = beacons.filter { it.id in serverBeacons }.associateTo(mutableMapOf()) { it.id to it.id }
        fun pairUp(belong: (JsonObject, SavedBeaconEntry) -> Boolean) {
            val free = serverBeacons.filterKeys { it !in found.values }
            val left = beacons.filter { it.id !in found }
            for (e in left) {
                val candidate = free.filterValues { belong(it, e) }.keys.singleOrNull() ?: continue
                if (left.count { belong(free.getValue(candidate), it) } == 1) found[e.id] = candidate
            }
        }
        pairUp { fields, e -> sharesId(fields, e) && fields["label"].string().equals(e.label, ignoreCase = true) }
        pairUp(::sharesId)
        pairUp { fields, e -> e.macAddress.isNotBlank() && fields["mac"].string().equals(e.macAddress, ignoreCase = true) }
        return found
    }

    private fun sharesId(fields: JsonObject, e: SavedBeaconEntry): Boolean =
        e.canonicalKey.isNotBlank() && fields["broadcastId"].string().equals(e.canonicalKey, ignoreCase = true)

    /** The fields both sides have filled in, differently. */
    private fun contested(e: SavedBeaconEntry, fields: JsonObject): Map<String, JsonElement> {
        val mine = BeaconFields.of(e).filterKeys { it in BeaconFields.LABELS }
        val near = listOf("x", "y").all { key -> closeBy(mine[key].number(), fields[key].number()) }
        return mine.filter { (key, value) ->
            filled(value) && filled(fields[key]) && !BeaconFields.same(value, fields[key]) && !(near && (key == "x" || key == "y"))
        }
    }

    private fun serverCheckpoint(cp: Checkpoint): String? =
        serverCheckpoints.filterValues { it["name"].string() == cp.id }.keys.firstOrNull()

    private fun Checkpoint.unchanged() = planned.any { it.id == id && it.floor == floor && closeBy(it.x, x) && closeBy(it.y, y) }

    private fun sameSpot(cp: Checkpoint, fields: JsonObject) =
        cp.floor == fields["floor"].string() && closeBy(cp.x, fields["x"].number()) && closeBy(cp.y, fields["y"].number())

    private fun filled(v: JsonElement?) = v != null && v !is JsonNull && v != JsonArray(emptyList())

    private fun closeBy(a: Double?, b: Double?) = a != null && b != null && abs(a - b) < 0.01

    private fun spot(floor: String?, x: Double?, y: Double?) =
        "floor $floor, ${"%.2f, %.2f".format(Locale.US, x ?: Double.NaN, y ?: Double.NaN)}"

    private fun shown(key: String, value: JsonElement?): String = when {
        key == "photo" -> "another photo"
        key == "batteryResetAtMs" -> value.number()?.let { DateFormat.getDateInstance(DateFormat.MEDIUM).format(Date(it.toLong())) }.orEmpty()
        key == "x" || key == "y" -> value.number()?.let { "%.2f".format(Locale.US, it) }.orEmpty()
        value is JsonArray -> value.strings().joinToString()
        else -> value.string().orEmpty()
    }

    companion object {
        const val CHECKPOINT = "cp:"
    }
}

/** A checkpoint as the Lab server's fields, and back. */
object CheckpointFields {
    fun created(cp: Checkpoint) = JsonObject(
        mapOf(
            "name" to JsonPrimitive(cp.id),
            "floor" to JsonPrimitive(cp.floor),
            "x" to JsonPrimitive(rounded(cp.x)),
            "y" to JsonPrimitive(rounded(cp.y)),
            "description" to JsonPrimitive(cp.description),
            "temporary" to JsonPrimitive(cp.temporary),
            "measured" to JsonPrimitive(cp.measured),
        ),
    )

    fun moved(floor: String, x: Double, y: Double) = JsonObject(
        mapOf(
            "floor" to JsonPrimitive(floor),
            "x" to JsonPrimitive(rounded(x)),
            "y" to JsonPrimitive(rounded(y)),
            "measured" to JsonPrimitive(true),
        ),
    )

    fun toCheckpoint(itemId: String, building: String, fields: JsonObject): Checkpoint? {
        return Checkpoint(
            id = fields["name"].string() ?: return null,
            building = building,
            floor = fields["floor"].string() ?: return null,
            x = fields["x"].number() ?: return null,
            y = fields["y"].number() ?: return null,
            description = fields["description"].string().orEmpty(),
            temporary = fields["temporary"].string() == "true",
            measured = fields["measured"].string() == "true",
            itemId = itemId,
        )
    }

    private fun rounded(v: Double) = kotlin.math.round(v * 1000) / 1000
}
