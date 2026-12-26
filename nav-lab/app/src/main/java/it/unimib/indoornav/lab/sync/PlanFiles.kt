package it.unimib.indoornav.lab.sync

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import java.io.File

/**
 * A building's floor plans and walkable areas from the server, one file per floor in the format of
 * assets/plans, with the id of every line and room beside it so that a change can find them again.
 */
class PlanFiles(private val dir: File) {
    val walkable: File get() = File(dir, "walkable.json")

    fun file(floor: String) = File(dir, "plan_$floor.json")

    fun floors(): List<String> = dir.list().orEmpty()
        .filter { it.startsWith("plan_") && it.endsWith(".json") }
        .map { it.removePrefix("plan_").removeSuffix(".json") }

    /** Returns whether any plan changed. */
    fun receive(snapshot: Snapshot, whole: Boolean): Boolean {
        val news = snapshot.items.filter { it.kind in Kinds.PLAN }
        if (news.isEmpty() && !whole) return false
        val floors = if (whole) mutableMapOf() else floors().associateWithTo(mutableMapOf(), ::read)
        val touched = mutableSetOf<String>()
        for (item in news) {
            if (item.kind == "floor") {
                touched += item.id
                if (item.deleted) floors.remove(item.id) else floors.getOrPut(item.id, ::Floor).bounds = item.fields["bounds"]
                continue
            }
            for ((name, floor) in floors) if (floor.remove(item.id)) touched += name
            if (item.deleted) continue
            val name = item.fields["floor"].string() ?: continue
            touched += name
            val floor = floors.getOrPut(name, ::Floor)
            if (item.kind == "line") {
                floor.lines[item.id] = item.fields["layer"].string().orEmpty() to (item.fields["points"] ?: continue)
            } else {
                floor.rooms[item.id] = JsonArray(listOf("x", "y", "number", "use").map { item.fields[it] ?: JsonPrimitive("") })
            }
        }
        for (name in touched + floors()) {
            val floor = floors[name]
            if (floor?.bounds == null) file(name).delete() else if (name in touched) file(name).writeAtomic(floor.toJson(name).toString())
        }
        return touched.isNotEmpty()
    }

    /** Saves the walkable areas as the engine reads them. */
    fun receive(grids: List<Grid>) {
        val all = JsonArray(grids.sortedBy { it.grid["floor"].number() }.map { it.grid })
        if (grids.isEmpty()) walkable.delete() else walkable.writeAtomic(JsonObject(mapOf("grids" to all)).toString())
    }

    private class Floor {
        var bounds: JsonElement? = null
        val lines = LinkedHashMap<String, Pair<String, JsonElement>>()
        val rooms = LinkedHashMap<String, JsonElement>()

        fun remove(id: String) = (lines.remove(id) != null) or (rooms.remove(id) != null)

        fun toJson(name: String): JsonObject {
            val layers = lines.entries.groupBy { it.value.first }
            return JsonObject(
                mapOf(
                    "floor" to JsonPrimitive(name),
                    "bounds" to bounds!!,
                    "layers" to JsonObject(layers.mapValues { (_, lines) -> JsonArray(lines.map { it.value.second }) }),
                    "rooms" to JsonArray(rooms.values.toList()),
                    "ids" to JsonObject(
                        layers.mapValues { (_, lines) -> ids(lines.map { it.key }) } + ("rooms" to ids(rooms.keys)),
                    ),
                ),
            )
        }

        private fun ids(all: Collection<String>) = JsonArray(all.map { JsonPrimitive(it) })
    }

    private fun read(floor: String): Floor {
        val root = SyncJson.parseToJsonElement(file(floor).readText()).jsonObject
        val ids = root.getValue("ids").jsonObject
        return Floor().apply {
            bounds = root["bounds"]
            for ((layer, all) in root.getValue("layers").jsonObject) {
                ids.getValue(layer).strings().zip(all.jsonArray) { id, points -> lines[id] = layer to points }
            }
            ids.getValue("rooms").strings().zip(root.getValue("rooms").jsonArray) { id, room -> rooms[id] = room }
        }
    }
}
