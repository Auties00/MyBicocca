package it.unimib.indoornav.lab.inventory

import android.content.Context
import it.unimib.indoornav.lab.format.CsvCodec
import it.unimib.indoornav.lab.sync.BeaconFields
import it.unimib.indoornav.lab.sync.writeAtomic
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.File
import java.util.UUID

/** One saved beacon before and after a change; [heard] if the phone noticed it by itself. */
data class BeaconChange(val before: SavedBeaconEntry?, val after: SavedBeaconEntry?, val heard: Boolean = false)

class BeaconInventoryRepository(context: Context) {
    private val json = Json {
        ignoreUnknownKeys = true
        prettyPrint = true
    }
    private val ioScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val storeFile = File(context.filesDir, STORE_FILE_NAME)
    private val lock = Any()

    private val _entries = MutableStateFlow(loadFromDisk())
    val entries: StateFlow<List<SavedBeaconEntry>> = _entries.asStateFlow()

    private var lastTelemetryPersistMs: Long = 0L

    /** Told of every change made on this phone, while the list is locked, so that the Lab server gets it. */
    @Volatile
    var onEdit: ((List<BeaconChange>) -> Unit)? = null

    private fun loadFromDisk(): List<SavedBeaconEntry> {
        if (!storeFile.exists()) return emptyList()
        return runCatching {
            json.decodeFromString<List<SavedBeaconEntry>>(storeFile.readText()).map(::withNumericPosition)
        }.getOrDefault(emptyList())
    }

    /** [opened] is the entry the form was filled from, so that only what the form changed is saved. */
    fun upsert(entry: SavedBeaconEntry, opened: SavedBeaconEntry? = null) {
        val now = System.currentTimeMillis()
        update { current ->
            val existing = current.firstOrNull { candidate ->
                candidate.id == entry.id ||
                    (entry.canonicalKey.isNotBlank() && candidate.canonicalKey == entry.canonicalKey) ||
                    (entry.macAddress.isNotBlank() && candidate.macAddress.equals(entry.macAddress, ignoreCase = true))
            }
            val merged = if (existing != null && existing.id == opened?.id) {
                BeaconFields.merge(existing, opened, entry).copy(updatedAtMs = now)
            } else if (existing != null) {
                entry.copy(
                    id = existing.id,
                    linkedKeys = (existing.linkedKeys + entry.linkedKeys + entry.canonicalKey)
                        .filter { it.isNotBlank() }
                        .distinct(),
                    seenFrameTypes = existing.seenFrameTypes + entry.seenFrameTypes,
                    createdAtMs = if (existing.createdAtMs > 0L) existing.createdAtMs else now,
                    updatedAtMs = now,
                )
            } else {
                entry.copy(
                    id = entry.id.ifBlank { UUID.randomUUID().toString() },
                    linkedKeys = (entry.linkedKeys + entry.canonicalKey)
                        .filter { it.isNotBlank() }
                        .distinct(),
                    createdAtMs = if (entry.createdAtMs > 0L) entry.createdAtMs else now,
                    updatedAtMs = now,
                )
            }
            // Only the entry being saved is replaced: dropping every entry that shares its ID or MAC once
            // wiped eight beacons after two of them briefly broadcast the same UID.
            onEdit?.invoke(listOf(BeaconChange(existing, merged)))
            current.filterNot { it.id == merged.id } + merged
        }
    }

    /** Adds the entries no saved beacon already covers (by ID or linked ID); returns how many were added. */
    fun importNew(imported: List<SavedBeaconEntry>): Int {
        var added = 0
        update { current ->
            val knownKeys = current.flatMap { it.linkedKeys + it.canonicalKey }.filter { it.isNotBlank() }.toSet()
            val fresh = imported.filter { entry -> (entry.linkedKeys + entry.canonicalKey).none { it in knownKeys } }
            onEdit?.invoke(fresh.map { BeaconChange(null, it) })
            added = fresh.size
            current + fresh
        }
        return added
    }

    /**
     * Puts back entries from an inventory export: each replaces the saved entry with the same id or ID,
     * the rest are added, and saved entries not in the file are kept. Returns (replaced, added).
     */
    fun restore(imported: List<SavedBeaconEntry>): Pair<Int, Int> {
        var replaced = 0
        update { current ->
            val result = current.toMutableList()
            val importedIds = imported.map { it.id }.toSet()
            val changes = mutableListOf<BeaconChange>()
            for (entry in imported) {
                val i = result.indexOfFirst { it.id == entry.id }
                    .takeIf { it >= 0 }
                    ?: result.indexOfFirst { it.id !in importedIds && it.canonicalKey == entry.canonicalKey }
                if (i >= 0) {
                    // On the server a beacon keeps its id for good.
                    val restored = if (onEdit == null) entry else entry.copy(id = result[i].id, status = result[i].status)
                    changes += BeaconChange(result[i], restored)
                    result[i] = restored
                    replaced++
                } else {
                    changes += BeaconChange(null, entry)
                    result += entry
                }
            }
            onEdit?.invoke(changes)
            result.toList()
        }
        return replaced to imported.size - replaced
    }

    fun updatePosition(id: String, x: Double?, y: Double?) = modify(id) { it.copy(x = x, y = y) }

    fun setPhoto(id: String, photoFile: String?) = modify(id) { it.copy(photoFile = photoFile) }

    private fun modify(id: String, change: (SavedBeaconEntry) -> SavedBeaconEntry) = update { current ->
        current.map { entry ->
            if (entry.id != id) return@map entry
            change(entry).copy(updatedAtMs = System.currentTimeMillis()).also { onEdit?.invoke(listOf(BeaconChange(entry, it))) }
        }
    }

    fun remove(id: String) = update { current ->
        current.firstOrNull { it.id == id }?.let { onEdit?.invoke(listOf(BeaconChange(it, null))) }
        current.filterNot { it.id == id }
    }

    /** Puts the Lab server's list in place, made by [next] from the present one. */
    fun replaceShared(next: (List<SavedBeaconEntry>) -> List<SavedBeaconEntry>) = update(next)

    /** Gives beacons the ids they have on the Lab server; their readings stay with them. */
    fun rename(ids: Map<String, String>) = update { list -> list.map { it.copy(id = ids[it.id] ?: it.id) } }

    /** Every change goes through here: made and shown under the lock, so that none undoes another. */
    private fun update(next: (List<SavedBeaconEntry>) -> List<SavedBeaconEntry>) {
        synchronized(lock) {
            val list = next(_entries.value)
            if (list == _entries.value) return
            _entries.value = list
        }
        persistAsync()
    }

    /** Copies the list aside, next to where it is kept. */
    fun backUp(name: String) = synchronized(lock) {
        File(storeFile.parentFile, "beacon_inventory.$name.json").writeText(json.encodeToString(_entries.value))
    }

    fun updateLiveTelemetry(liveGrouped: List<GroupedLiveBeacon>, nowMs: Long = System.currentTimeMillis()) {
        if (liveGrouped.isEmpty()) return
        var structureChanged = false
        var telemetryChanged = false
        synchronized(lock) {
            val current = _entries.value
            if (current.isEmpty()) return
            val heard = mutableListOf<BeaconChange>()
            val updated = current.map { saved ->
                // A live beacon whose ID another entry owns is that beacon, even if it shares this entry's
                // MAC or a linked ID (e.g. a UID pasted onto the wrong beacon): don't fold it in here.
                val ownedElsewhere = current.filter { it.id != saved.id }
                    .flatMap { it.linkedKeys + it.canonicalKey }
                    .filter { it.isNotBlank() }
                    .toSet()
                val live = liveGrouped.firstOrNull {
                    BeaconGrouping.matchesSavedEntry(saved, it) && it.identityKey !in ownedElsewhere
                }
                if (live == null) {
                    saved
                } else {
                    val nextLinked = (saved.linkedKeys + live.canonicalKeys.filter { it !in ownedElsewhere })
                        .filter { it.isNotBlank() }
                        .distinct()
                    val nextFrames = saved.seenFrameTypes + live.frameTypes
                    val nextCanonical = if (live.identityKey.startsWith("ed:") || saved.canonicalKey.isBlank()) {
                        live.identityKey
                    } else {
                        saved.canonicalKey
                    }
                    val nextMac = live.macAddress.ifBlank { saved.macAddress }
                    if (nextLinked != saved.linkedKeys ||
                        nextFrames != saved.seenFrameTypes ||
                        nextCanonical != saved.canonicalKey ||
                        nextMac != saved.macAddress
                    ) {
                        structureChanged = true
                    }
                    telemetryChanged = true
                    val next = saved.copy(
                        canonicalKey = nextCanonical,
                        macAddress = nextMac,
                        linkedKeys = nextLinked,
                        seenFrameTypes = nextFrames,
                        lastRssi = live.currentRssi,
                        lastMedianRssi = live.medianRssi,
                        lastTxPowerAdv = live.txPowerAdv ?: saved.lastTxPowerAdv,
                        lastBattMv = live.tlmBattMv ?: saved.lastBattMv,
                        lastTempC = live.tlmTempC ?: saved.lastTempC,
                        lastSeenMs = maxOf(saved.lastSeenMs, live.lastSeenMs),
                    )
                    if (nextLinked != saved.linkedKeys || nextFrames != saved.seenFrameTypes || nextMac != saved.macAddress) {
                        heard += BeaconChange(saved, next, heard = true)
                    }
                    next
                }
            }
            if (heard.isNotEmpty()) onEdit?.invoke(heard)
            if (telemetryChanged) _entries.value = updated
        }
        if (telemetryChanged) {
            if (structureChanged || nowMs - lastTelemetryPersistMs >= TELEMETRY_PERSIST_INTERVAL_MS) {
                lastTelemetryPersistMs = nowMs
                persistAsync()
            }
        }
    }

    suspend fun exportCatalogCsv(surveyDir: File): File = withContext(Dispatchers.IO) {
        surveyDir.mkdirs()
        val snapshot = _entries.value
        val outFile = File(surveyDir, CATALOG_CSV_NAME)
        val tmpFile = File(surveyDir, "$CATALOG_CSV_NAME.tmp")
        tmpFile.bufferedWriter().use { bw ->
            bw.write(
                listOf(
                    "id",
                    "canonical_key",
                    "mac_address",
                    "linked_keys",
                    "label",
                    "alphanumeric_code",
                    "building",
                    "floor",
                    "position_description",
                    "seen_frame_types",
                    "last_rssi",
                    "last_median_rssi",
                    "last_tx_power_adv",
                    "last_batt_mv",
                    "last_temp_c",
                    "last_seen_ms",
                    "created_at_ms",
                    "updated_at_ms",
                    "x",
                    "y",
                    "adv_interval_ms",
                    "active_slots",
                    "battery_reset_at_ms",
                    "photo_file",
                ).joinToString(","),
            )
            bw.newLine()
            for (e in snapshot) {
                bw.write(
                    CsvCodec.formatRow(
                        e.id,
                        e.canonicalKey,
                        e.macAddress,
                        e.linkedKeys.joinToString(";"),
                        e.label,
                        e.alphanumericCode,
                        e.building,
                        e.floor,
                        e.positionDescription,
                        e.seenFrameTypes.joinToString(";") { it.wireName },
                        e.lastRssi ?: "",
                        e.lastMedianRssi ?: "",
                        e.lastTxPowerAdv ?: "",
                        e.lastBattMv ?: "",
                        e.lastTempC ?: "",
                        e.lastSeenMs,
                        e.createdAtMs,
                        e.updatedAtMs,
                        e.x ?: "",
                        e.y ?: "",
                        e.advIntervalMs,
                        e.activeSlots.joinToString(";") { it.name },
                        e.batteryResetAtMs ?: "",
                        e.photoFile ?: "",
                    ),
                )
                bw.newLine()
            }
        }
        if (!tmpFile.renameTo(outFile)) {
            tmpFile.copyTo(outFile, overwrite = true)
            tmpFile.delete()
        }
        outFile
    }

    private fun persistAsync() {
        ioScope.launch {
            synchronized(lock) { runCatching { storeFile.writeAtomic(json.encodeToString(_entries.value)) } }
        }
    }

    private companion object {
        const val STORE_FILE_NAME = "beacon_inventory.json"
        const val CATALOG_CSV_NAME = "beacon_inventory_catalog.csv"
        const val TELEMETRY_PERSIST_INTERVAL_MS = 10_000L
    }
}

// Entries imported before positions were numeric carry them in the description as "x 19.31 m, y 6.16 m, ...".
private val TEXT_POSITION = Regex("""^x (-?\d+(?:\.\d+)?) m, y (-?\d+(?:\.\d+)?) m(?:, (.*))?$""")

internal fun withNumericPosition(entry: SavedBeaconEntry): SavedBeaconEntry {
    if (entry.x != null) return entry
    val match = TEXT_POSITION.matchEntire(entry.positionDescription.trim()) ?: return entry
    return entry.copy(
        x = match.groupValues[1].toDouble(),
        y = match.groupValues[2].toDouble(),
        positionDescription = match.groupValues[3],
    )
}
