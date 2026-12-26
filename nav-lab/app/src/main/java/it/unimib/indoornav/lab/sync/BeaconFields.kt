package it.unimib.indoornav.lab.sync

import it.unimib.indoornav.lab.format.BeaconFrameType
import it.unimib.indoornav.lab.inventory.BeaconBattery
import it.unimib.indoornav.lab.inventory.BeaconSlot
import it.unimib.indoornav.lab.inventory.SavedBeaconEntry
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.longOrNull
import kotlin.math.round

/** A saved beacon as the Lab server's fields, and back. */
object BeaconFields {
    private val PHOTO_NAME = Regex("""([0-9a-f]{64})\.jpg""")
    private const val OTHER_IDS_MAX = 40

    /** What each field is called when differences are listed. */
    val LABELS = linkedMapOf(
        "label" to "Label",
        "code" to "Code",
        "broadcastId" to "Beacon ID",
        "building" to "Building",
        "floor" to "Floor",
        "x" to "x",
        "y" to "y",
        "place" to "Position notes",
        "intervalMs" to "Interval (ms)",
        "slots" to "Slots",
        "batteryResetAtMs" to "Battery replaced",
        "photo" to "Photo",
    )

    /** Every field the phone knows; null where it has nothing. Status is left out, see [placed]. */
    fun of(e: SavedBeaconEntry): Map<String, JsonElement> = buildMap {
        put("label", text(e.label, 80) ?: text(e.alphanumericCode, 80) ?: JsonPrimitive("Beacon"))
        put("code", text(e.alphanumericCode, 80).orNull())
        put("broadcastId", text(e.canonicalKey, 120).orNull())
        put("otherIds", list((e.linkedKeys - e.canonicalKey).filter { it.isNotBlank() }.distinct().take(OTHER_IDS_MAX)))
        put("mac", text(e.macAddress, 40).orNull())
        put("building", text(e.building, 40).orNull())
        put("floor", floorName(e.floor)?.let { JsonPrimitive(it.take(40)) }.orNull())
        put("x", metres(e.x))
        put("y", metres(e.y))
        put("place", text(e.positionDescription, 1000).orNull())
        put("intervalMs", JsonPrimitive(e.advIntervalMs))
        put("slots", list(e.activeSlots.map { it.name }.sorted()))
        put("frames", list(e.seenFrameTypes.map { it.wireName }.sorted()))
        put("batteryResetAtMs", e.batteryResetAtMs?.let { JsonPrimitive(it) }.orNull())
        put("createdAtMs", e.createdAtMs.takeIf { it > 0 }?.let { JsonPrimitive(it) }.orNull())
        when (val name = e.photoFile) {
            null -> put("photo", JsonNull)
            // A photo from before the server isn't named by its hash yet, so nothing can be said of it.
            else -> photoHash(name)?.let { put("photo", JsonPrimitive(it)) }
        }
    }

    /** The fields of [after] that differ from [before]. */
    fun changes(before: SavedBeaconEntry, after: SavedBeaconEntry): JsonObject {
        val old = of(before)
        return JsonObject(of(after).filter { (key, value) -> key in old && !same(old.getValue(key), value) })
    }

    /** The fields of a new item, without the empty ones. */
    fun created(e: SavedBeaconEntry): JsonObject =
        JsonObject(of(e).filterValues { it !is JsonNull } + ("status" to JsonPrimitive(if (e.x != null && e.y != null) "mounted" else "spare")))

    /** Placing a spare beacon on the plan means it now hangs there. */
    fun placed(changes: JsonObject, status: String?): JsonObject =
        if (status == "spare" && changes["x"].let { it != null && it !is JsonNull }) {
            JsonObject(changes + ("status" to JsonPrimitive("mounted")))
        } else {
            changes
        }

    /**
     * What a phone heard and nobody has written down yet: more frames, more IDs, or an address where there
     * was none. It never replaces a value, so two beacons swapping an ID can't rewrite each other.
     */
    fun heard(shared: JsonObject, e: SavedBeaconEntry): JsonObject {
        val now = of(e)
        fun added(key: String): JsonArray? {
            val old = (shared[key] as? JsonArray).orEmpty()
            val new = (now.getValue(key) as JsonArray).filter { it !in old && it != shared["broadcastId"] }
            return JsonArray((old + new).take(OTHER_IDS_MAX)).takeIf { it.size > old.size }
        }
        return JsonObject(
            buildMap {
                added("frames")?.let { put("frames", it) }
                added("otherIds")?.let { put("otherIds", it) }
                if (shared["mac"] == null && now["mac"] !is JsonNull) put("mac", now.getValue("mac"))
            },
        )
    }

    /** [e] with these fields; a field that is missing here stays as it is. */
    fun applyTo(e: SavedBeaconEntry, fields: Map<String, JsonElement>, hasPhoto: (String) -> Boolean): SavedBeaconEntry {
        var out = e
        fun <T> on(key: String, read: (JsonElement) -> T, write: SavedBeaconEntry.(T) -> SavedBeaconEntry) {
            fields[key]?.let { out = out.write(read(it)) }
        }
        on("label", { it.string().orEmpty() }) { copy(label = it) }
        on("code", { it.string().orEmpty() }) { copy(alphanumericCode = it) }
        on("broadcastId", { it.string().orEmpty() }) { copy(canonicalKey = it) }
        on("otherIds", { it.strings() }) { copy(linkedKeys = it) }
        if ("broadcastId" in fields || "otherIds" in fields) {
            out = out.copy(linkedKeys = (listOf(out.canonicalKey) + out.linkedKeys).filter { it.isNotBlank() }.distinct())
        }
        on("mac", { it.string().orEmpty() }) { copy(macAddress = it) }
        on("building", { it.string().orEmpty() }) { copy(building = it) }
        on("floor", { it.string() }) { copy(floor = if (it == floorName(floor)) floor else it?.let { f -> "Floor $f" }.orEmpty()) }
        on("x", { it.number() }) { copy(x = it) }
        on("y", { it.number() }) { copy(y = it) }
        on("place", { it.string().orEmpty() }) { copy(positionDescription = it) }
        on("intervalMs", { it.number()?.toInt() }) { copy(advIntervalMs = it ?: BeaconBattery.DEFAULT_INTERVAL_MS) }
        on("slots", { it.strings() }) { names -> copy(activeSlots = BeaconSlot.entries.filter { it.name in names }.toSet()) }
        on("frames", { it.strings() }) { names -> copy(seenFrameTypes = BeaconFrameType.entries.filter { it.wireName in names }.toSet()) }
        on("batteryResetAtMs", { (it as? JsonPrimitive)?.longOrNull }) { copy(batteryResetAtMs = it) }
        on("createdAtMs", { (it as? JsonPrimitive)?.longOrNull }) { copy(createdAtMs = it ?: createdAtMs) }
        on("photo", { it.string() }) { sha -> copy(photoFile = sha?.takeIf(hasPhoto)?.let(::photoName)) }
        on("status", { it.string() }) { copy(status = it) }
        return out
    }

    /** The server's item as a saved beacon, keeping what only this phone knows: its last readings. */
    fun toEntry(id: String, fields: JsonObject, known: SavedBeaconEntry?, hasPhoto: (String) -> Boolean): SavedBeaconEntry? {
        if (fields["label"] == null) return null
        val base = known ?: SavedBeaconEntry(id = id, canonicalKey = "", macAddress = "", label = "", building = "", floor = "")
        val all = (LABELS.keys + listOf("otherIds", "mac", "frames", "status")).associateWith { fields[it] ?: JsonNull } + fields
        return applyTo(base.copy(id = id), all, hasPhoto)
    }

    /**
     * What a form that was opened on [opened] and gives [edited] does to [now]: only the fields the form
     * changed, so a position that arrived while it was open isn't put back.
     */
    fun merge(now: SavedBeaconEntry, opened: SavedBeaconEntry, edited: SavedBeaconEntry): SavedBeaconEntry {
        val merged = applyTo(now, changes(opened, edited)) { true }
        return if (edited.photoFile == opened.photoFile) merged.copy(photoFile = now.photoFile) else merged.copy(photoFile = edited.photoFile)
    }

    /** Floors as the plans name them: "Floor 0" is T and the basement 1i. Null if there is none. */
    fun floorName(floor: String): String? = when (val name = floor.trim().removePrefix("Floor").trim()) {
        "" -> null
        "0" -> "T"
        "-1" -> "1i"
        else -> name
    }

    fun photoHash(fileName: String): String? = PHOTO_NAME.matchEntire(fileName)?.groupValues?.get(1)

    fun photoName(sha: String) = "$sha.jpg"

    /** Lists are compared as sets, and numbers however they are written. */
    fun same(a: JsonElement?, b: JsonElement?): Boolean {
        val x = a.takeUnless { it is JsonNull || it == JsonArray(emptyList()) }
        val y = b.takeUnless { it is JsonNull || it == JsonArray(emptyList()) }
        return when {
            x is JsonArray && y is JsonArray -> x.toSet() == y.toSet()
            x is JsonPrimitive && y is JsonPrimitive && !x.isString && !y.isString -> x.doubleOrNull == y.doubleOrNull
            else -> x == y
        }
    }

    private fun text(value: String, max: Int): JsonElement? = value.trim().take(max).takeIf { it.isNotEmpty() }?.let { JsonPrimitive(it) }

    private fun list(values: List<String>) = JsonArray(values.map { JsonPrimitive(it) })

    /** To the millimetre, which is finer than anything was measured. */
    private fun metres(v: Double?): JsonElement = v?.takeIf { it.isFinite() }?.let { JsonPrimitive(round(it * 1000) / 1000) }.orNull()

    private fun JsonElement?.orNull(): JsonElement = this ?: JsonNull
}

internal fun JsonElement?.string(): String? = (this as? JsonPrimitive)?.contentOrNull
internal fun JsonElement?.number(): Double? = (this as? JsonPrimitive)?.doubleOrNull
internal fun JsonElement?.strings(): List<String> = (this as? JsonArray)?.mapNotNull { it.string() }.orEmpty()
