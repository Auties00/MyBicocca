package it.unimib.indoornav.lab.sync

import android.content.Context
import it.unimib.indoornav.lab.data.SessionRepository
import it.unimib.indoornav.lab.format.PlaceCheck
import it.unimib.indoornav.lab.format.RecordingId
import it.unimib.indoornav.lab.format.SessionManifest
import it.unimib.indoornav.lab.inventory.BeaconInventoryRepository
import it.unimib.indoornav.lab.service.RecordingCoordinator
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.selects.select
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import java.io.File
import java.io.IOException
import java.security.DigestOutputStream
import java.security.MessageDigest
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

@Serializable
enum class UploadStatus { WAITING, SENT, HELD }

@Serializable
data class Upload(
    val status: UploadStatus,
    /** Why it stays on the phone, for [UploadStatus.HELD]. */
    val reason: String = "",
    val withoutLocation: Boolean = false,
    val zipSha: String? = null,
    /** Hash of the name and details the server has, to notice a correction. */
    val sentDetails: String? = null,
)

/**
 * Copies recordings to the Lab server. The ones made in the shared building go by themselves once saved, over
 * Wi-Fi that isn't metered and never while recording; the rest only when the user sends them. Nothing is
 * ever deleted from the phone.
 */
class RecordingUploads(
    private val context: Context,
    private val sessions: SessionRepository,
    private val beacons: BeaconInventoryRepository,
    private val sync: LabSync,
    private val recorder: RecordingCoordinator,
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val file = File(context.filesDir, "uploads.json")
    private val oneAtATime = Mutex()
    private val checking = Mutex()

    private val _uploads = MutableStateFlow(load())

    /** What happened to each recording so far, by its id. */
    val uploads: StateFlow<Map<String, Upload>> = _uploads.asStateFlow()

    private val _sending = MutableStateFlow<String?>(null)
    val sending: StateFlow<String?> = _sending.asStateFlow()

    init {
        scope.launch {
            combine(recorder.open, sync.state) { open, s -> s.paired && open.isEmpty() }
                .distinctUntilChanged().filter { it }.collect { check() }
        }
    }

    /** Looks for recordings that nobody has decided about yet, and for sent ones whose details were corrected. */
    fun check() {
        if (!sync.state.value.paired) return
        scope.launch {
            checking.withLock {
                val found = recordings()
                for ((id, recording) in found) {
                    // Recordings from before ids are left for labtools, which sends whole visits.
                    if (id in uploads.value || recording.manifest.recording_id == null) continue
                    val doubt = PlaceCheck.doubt(recording.dir, recording.manifest, LabSync.BUILDING, placedIds())
                    set(id, if (doubt == null) Upload(UploadStatus.WAITING) else Upload(UploadStatus.HELD, doubt))
                }
                val waiting = uploads.value.any { (id, u) -> u.status == UploadStatus.WAITING && id in found }
                if (waiting || found.any { corrected(it.key, it.value) }) UploadWorker.schedule(context, running = _sending.value != null)
            }
        }
    }

    /** Null if [dir] was recorded in the building, else why it may not have been. */
    fun doubtAbout(dir: File): String? = PlaceCheck.doubt(dir, LabSync.BUILDING, placedIds())

    /** Sends a recording because the user asked, whatever it is. */
    fun sendAnyway(dir: File, withoutLocation: Boolean) {
        val id = RecordingId.of(read(dir)?.manifest ?: return)
        set(id, Upload(UploadStatus.WAITING, withoutLocation = withoutLocation))
        UploadWorker.schedule(context, running = _sending.value != null)
    }

    /** Forgets everything when the phone leaves the server, which may be another one next time. */
    fun forget() {
        _uploads.value = emptyMap()
        file.delete()
    }

    /** Sends what is waiting, for [UploadWorker]. False if it should be tried again. */
    suspend fun sendWaiting(): Boolean = oneAtATime.withLock {
        if (!sync.state.value.paired) return true
        val finished = coroutineScope {
            val work = async(Dispatchers.IO) { runCatching { sendAll() } }
            val interrupted = async { recorder.uiState.first { it.isRecording } }
            select {
                work.onAwait { it }
                interrupted.onAwait { Result.failure(IOException("a recording started")) }
            }.also {
                work.cancel()
                interrupted.cancel()
            }
        }
        _sending.value = null
        finished.isSuccess
    }

    private suspend fun sendAll() {
        // The details name the revision of the beacons in use, so this phone's own edits go first.
        if (!sync.sendWaiting()) throw IOException("edits are still waiting")
        val server = sync.connected ?: return
        while (true) {
            val found = recordings()
            val (id, recording) = found.entries.firstOrNull { (id, r) -> uploads.value[id]?.status == UploadStatus.WAITING || corrected(id, r) } ?: return
            _sending.value = id
            try {
                send(server, id, recording)
            } catch (e: ServerRefused) {
                when (e.status) {
                    // It will never be taken: say why, and don't hold up the others.
                    400, 413 -> set(id, Upload(UploadStatus.HELD, "the server refused it (${e.message})", uploads.value.getValue(id).withoutLocation))
                    // The zip isn't there after all: start it over next time.
                    409 -> set(id, uploads.value.getValue(id).copy(status = UploadStatus.WAITING, zipSha = null))
                }
                if (e.status != 400 && e.status != 413) throw e
            }
        }
    }

    private suspend fun send(server: LabServer, id: String, recording: Recording) {
        val upload = uploads.value.getValue(id)
        val sha = upload.zipSha ?: sendZip(server, id, recording, upload.withoutLocation)
        val m = recording.manifest
        server.sendRecordingInfo(id, RecordingInfo(recording.dir.name, m.venue_edit?.let(sync::revOf) ?: m.venue_rev, sha, recording.text))
        set(id, upload.copy(status = UploadStatus.SENT, zipSha = sha, sentDetails = recording.details))
    }

    /** Returns the zip's hash. */
    private suspend fun sendZip(server: LabServer, id: String, recording: Recording, withoutLocation: Boolean): String {
        val zip = File(File(context.cacheDir, "uploads").apply { mkdirs() }, "$id.zip")
        try {
            val sha = runInterruptible { pack(recording.dir, zip, withoutLocation) }
            if (zip.length() > LabServer.MAX_RECORDING_BYTES) throw ServerRefused(413, "it is too big")
            server.sendRecording(id, zip, sha)
            set(id, uploads.value.getValue(id).copy(zipSha = sha))
            return sha
        } finally {
            zip.delete()
        }
    }

    private fun corrected(id: String, r: Recording): Boolean =
        uploads.value[id]?.let { it.status == UploadStatus.SENT && it.sentDetails != r.details } == true

    private fun placedIds(): Map<String, String> = beacons.entries.value.filter { it.building == LabSync.BUILDING && it.locates }
        .flatMap { e -> (e.linkedKeys + e.canonicalKey).filter { it.isNotBlank() }.map { it.lowercase() to e.id } }.toMap()

    private class Recording(val dir: File, val text: String, val manifest: SessionManifest) {
        val details = MessageDigest.getInstance("SHA-256").digest("${dir.name}\n$text".toByteArray()).hex()
    }

    private fun read(dir: File): Recording? = runCatching {
        val text = File(dir, "manifest.json").readText()
        Recording(dir, text, SessionManifest.fromJsonString(text))
    }.getOrNull()

    /** The finished recordings by id. */
    private fun recordings(): Map<String, Recording> {
        val open = recorder.open.value
        return sessions.sessionsRootDir().listFiles { f -> f.isDirectory && f.name != "survey" && f.name !in open }.orEmpty()
            .mapNotNull(::read)
            // While it is being written, the manifest has no streams yet.
            .filter { it.manifest.streams.isNotEmpty() }
            .associateBy { RecordingId.of(it.manifest) }
    }

    @Synchronized
    private fun set(id: String, upload: Upload) {
        _uploads.value += id to upload
        file.writeAtomic(SyncJson.encodeToString(_uploads.value))
    }

    private fun load(): Map<String, Upload> =
        runCatching { SyncJson.decodeFromString<Map<String, Upload>>(file.readText()) }.getOrDefault(emptyMap())
}

/** Zips a recording's files under its folder's name; returns the zip's SHA-256. */
internal fun pack(dir: File, zip: File, withoutLocation: Boolean): String {
    val sha = MessageDigest.getInstance("SHA-256")
    ZipOutputStream(DigestOutputStream(zip.outputStream().buffered(), sha)).use { out ->
        for (f in dir.listFiles().orEmpty().filter { it.isFile && !(withoutLocation && it.name == "gnss.csv") }.sortedBy { it.name }) {
            out.putNextEntry(ZipEntry("${dir.name}/${f.name}"))
            f.inputStream().use { it.copyTo(out) }
            out.closeEntry()
            if (Thread.interrupted()) throw InterruptedException()
        }
    }
    return sha.digest().hex()
}

internal fun ByteArray.hex(): String = joinToString("") { "%02x".format(it) }
