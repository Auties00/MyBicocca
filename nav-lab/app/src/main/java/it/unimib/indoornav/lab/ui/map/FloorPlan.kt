package it.unimib.indoornav.lab.ui.map

import android.content.Context
import androidx.compose.ui.graphics.Path
import it.unimib.indoornav.lab.sync.BeaconFields
import it.unimib.indoornav.lab.sync.PlanFiles
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.float
import java.io.File
import java.util.concurrent.ConcurrentHashMap

data class PlanRoom(val x: Float, val y: Float, val number: String, val use: String)

/**
 * One floor of a building, in metres in the building's plan frame (the frame of layouts.csv). The ones in
 * assets/plans are written from the DXFs by scripts/export_floorplans.py.
 */
class FloorPlan(
    val building: String,
    val floor: String,
    val x0: Float,
    val y0: Float,
    val x1: Float,
    val y1: Float,
    val walls: Path,
    val openings: Path,
    val stairs: Path,
    val rooms: List<PlanRoom>,
) {
    val width get() = x1 - x0
    val height get() = y1 - y0

    companion object {
        internal fun parse(building: String, floor: String, root: JsonObject): FloorPlan {
            val b = root.getValue("bounds").jsonArray.map { it.jsonPrimitive.float }
            val layers = root.getValue("layers").jsonObject
            fun pathOf(name: String) = Path().apply {
                (layers[name] as? JsonArray)?.forEach { poly ->
                    val pts = poly.jsonArray
                    for (i in 0 until pts.size / 2) {
                        val x = pts[2 * i].jsonPrimitive.float
                        val y = pts[2 * i + 1].jsonPrimitive.float
                        if (i == 0) moveTo(x, y) else lineTo(x, y)
                    }
                }
            }
            val rooms = root["rooms"]?.jsonArray?.map { r ->
                val a = r.jsonArray
                PlanRoom(a[0].jsonPrimitive.float, a[1].jsonPrimitive.float, a[2].jsonPrimitive.content, a[3].jsonPrimitive.content)
            }.orEmpty()
            return FloorPlan(building, floor, b[0], b[1], b[2], b[3], pathOf("walls"), pathOf("openings"), pathOf("stairs"), rooms)
        }
    }
}

/**
 * The floor plans of every building: the Lab server's where the phone is paired and has them, else the ones
 * shipped in the app.
 */
class FloorPlans(private val context: Context) {
    private val cache = ConcurrentHashMap<String, FloorPlan>()
    private val _version = MutableStateFlow(0)

    /** Goes up whenever a plan changes. */
    val version: StateFlow<Int> = _version.asStateFlow()

    fun reload() {
        cache.clear()
        _version.update { it + 1 }
    }

    private fun shared(building: String) = PlanFiles(File(context.filesDir, "shared/$building")).takeIf { it.floors().isNotEmpty() }

    private fun shipped(): List<Pair<String, String>> = context.assets.list("plans").orEmpty()
        .filter { it.endsWith(".json") && '_' in it }
        .map { it.substringBefore('_') to it.substringAfter('_').removeSuffix(".json") }

    /** [wanted] if it has plans; else one that does, as when the last recording was set up at home. */
    fun mappedBuilding(wanted: String): String {
        val name = wanted.trim().ifBlank { "U14" }
        val withPlans = shipped().map { it.first }.distinct().sorted()
        return when {
            name in withPlans || shared(name) != null || withPlans.isEmpty() -> name
            "U14" in withPlans -> "U14"
            else -> withPlans.first()
        }
    }

    /** Floors with a plan for [building], in the order they stack: basement, ground, then up. */
    fun floorsOf(building: String): List<String> {
        val order = listOf("1i", "T", "1", "2", "3", "4", "5")
        val floors = shared(building)?.floors() ?: shipped().filter { it.first == building }.map { it.second }
        return floors.sortedBy { order.indexOf(it).let { i -> if (i < 0) 99 else i } }
    }

    fun load(building: String, floor: String): FloorPlan? =
        cache["$building/$floor"] ?: runCatching {
            val text = shared(building)?.file(floor)?.readText()
                ?: context.assets.open("plans/${building}_$floor.json").bufferedReader().use { it.readText() }
            FloorPlan.parse(building, floor, Json.parseToJsonElement(text).jsonObject)
        }.getOrNull()?.also { cache["$building/$floor"] = it }

    /** Where a person can walk in [building], as the engine reads it. */
    fun walkable(building: String): String? = shared(building)?.walkable?.takeIf { it.isFile }?.readText()
        ?: runCatching { context.assets.open("nav/$building.json").bufferedReader().use { it.readText() } }.getOrNull()
}

/** A saved beacon's floor ("Floor 1", "1", "T") as a plan floor id. */
fun planFloorOf(floor: String): String = BeaconFields.floorName(floor).orEmpty()
