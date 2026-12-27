package it.unimib.indoornav.lab.data

import android.content.Context
import it.unimib.indoornav.lab.format.QuickLookStatus
import it.unimib.indoornav.lab.format.SessionEvaluator
import it.unimib.indoornav.lab.format.SessionHealthReport
import it.unimib.indoornav.lab.format.SessionManifest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.coroutines.withContext
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileOutputStream
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

data class SessionItem(
    val dir: File,
    val folderName: String,
    val manifest: SessionManifest?,
    val health: SessionHealthReport,
    val lastModifiedMs: Long,
)

@Serializable
private data class CachedHealth(
    val fingerprint: String,
    val status: QuickLookStatus,
    val durationSec: Double,
    val sizeBytes: Long,
    val streamRows: Map<String, Long>,
    val findings: List<String>,
) {
    fun toReport() = SessionHealthReport(status, durationSec, sizeBytes, streamRows, findings)

    companion object {
        fun of(fingerprint: String, r: SessionHealthReport) =
            CachedHealth(fingerprint, r.status, r.durationSec, r.sizeBytes, r.streamRows, r.findings)
    }
}

class SessionRepository(private val context: Context) {
    fun sessionsRootDir(): File {
        val base = context.getExternalFilesDir(null) ?: context.filesDir
        return File(base, "sessions").apply { mkdirs() }
    }

    fun surveyDir(): File {
        return File(sessionsRootDir(), "survey").apply { mkdirs() }
    }

    private val _sessions = MutableStateFlow<List<SessionItem>?>(null)

    /** The last list read, kept while the app runs so the Sessions screen opens at once; null before the first read. */
    val sessions: StateFlow<List<SessionItem>?> = _sessions.asStateFlow()

    private val refreshLock = Mutex()
    private val cacheJson = Json { ignoreUnknownKeys = true }
    private val healthCacheFile get() = File(context.filesDir, "session_health_cache.json")
    private var healthCache: MutableMap<String, CachedHealth>? = null

    /**
     * Re-reads the sessions folder. The health check reads every CSV line, so its result is cached on disk per
     * folder and redone only when the folder's files change.
     */
    suspend fun refresh(): List<SessionItem> = refreshLock.withLock {
        withContext(Dispatchers.IO) {
            val cache = healthCache ?: loadHealthCache().also { healthCache = it }
            val root = sessionsRootDir()
            val dirs = root.listFiles { f -> f.isDirectory && f.name != "survey" }?.toList() ?: emptyList()
            val previous = _sessions.value.orEmpty().associateBy { it.folderName }
            var cacheChanged = cache.keys.retainAll(dirs.map { it.name }.toSet())

            val items = coroutineScope {
                dirs.map { dir ->
                    async(evaluationDispatcher) {
                        val fingerprint = fingerprint(dir)
                        val cached = synchronized(cache) { cache[dir.name] }?.takeIf { it.fingerprint == fingerprint }
                        val known = previous[dir.name]
                        val manifest = if (cached != null && known != null) known.manifest else readManifest(dir)
                        val health = cached?.toReport() ?: evaluate(dir, manifest).also {
                            synchronized(cache) { cache[dir.name] = CachedHealth.of(fingerprint, it) }
                            cacheChanged = true
                        }
                        SessionItem(dir, dir.name, manifest, health, dir.lastModified())
                    }
                }.awaitAll()
            }.sortedByDescending { it.manifest?.clock?.wall_ms?.takeIf { ms -> ms > 0 } ?: it.lastModifiedMs }

            if (cacheChanged) saveHealthCache(cache)
            _sessions.value = items
            items
        }
    }

    private fun readManifest(dir: File): SessionManifest? {
        val manifestFile = File(dir, "manifest.json")
        if (!manifestFile.exists()) return null
        return runCatching { SessionManifest.fromJsonString(manifestFile.readText()) }.getOrNull()
    }

    private fun evaluate(dir: File, manifest: SessionManifest?): SessionHealthReport =
        runCatching { SessionEvaluator.evaluateDirectory(dir, manifest) }
            .getOrElse {
                SessionHealthReport(
                    status = QuickLookStatus.RED,
                    durationSec = 0.0,
                    sizeBytes = 0L,
                    streamRows = emptyMap(),
                    findings = listOf("Failed to inspect session: ${it.message}"),
                )
            }

    private fun fingerprint(dir: File): String {
        val files = dir.listFiles()?.filter { it.isFile } ?: emptyList()
        return "${files.size}:${files.sumOf { it.length() }}:${files.maxOfOrNull { it.lastModified() } ?: 0}"
    }

    private fun loadHealthCache(): MutableMap<String, CachedHealth> =
        runCatching {
            cacheJson.decodeFromString<Map<String, CachedHealth>>(healthCacheFile.readText()).toMutableMap()
        }.getOrElse { mutableMapOf() }

    private fun saveHealthCache(cache: Map<String, CachedHealth>) {
        runCatching {
            val tmp = File(healthCacheFile.path + ".tmp")
            tmp.writeText(cacheJson.encodeToString(synchronized(cache) { cache.toMap() }))
            tmp.renameTo(healthCacheFile)
        }
    }

    suspend fun listSurveyFiles(): List<File> = withContext(Dispatchers.IO) {
        surveyDir().listFiles { f -> f.isFile }?.sortedByDescending { it.lastModified() } ?: emptyList()
    }

    suspend fun deleteSession(dir: File): Boolean = withContext(Dispatchers.IO) {
        dir.deleteRecursively().also { _sessions.update { list -> list?.filterNot { it.dir == dir } } }
    }

    suspend fun zipSession(sessionDir: File): File = withContext(Dispatchers.IO) {
        val zipCacheDir = File(context.cacheDir, "zips").apply { mkdirs() }
        val zipFile = File(zipCacheDir, "${sessionDir.name}.zip")
        if (zipFile.exists()) zipFile.delete()

        ZipOutputStream(BufferedOutputStream(FileOutputStream(zipFile))).use { zos ->
            val files = sessionDir.listFiles()?.filter { it.isFile }?.sortedBy { it.name } ?: emptyList()
            for (file in files) {
                val entry = ZipEntry("${sessionDir.name}/${file.name}")
                zos.putNextEntry(entry)
                file.inputStream().use { input -> input.copyTo(zos) }
                zos.closeEntry()
            }
        }
        zipFile
    }

    /** One zip holding every given session as its own folder. */
    suspend fun zipSessions(sessionDirs: List<File>): File = withContext(Dispatchers.IO) {
        val zipCacheDir = File(context.cacheDir, "zips").apply { mkdirs() }
        zipCacheDir.listFiles()?.filter { it.name.startsWith(MULTI_ZIP_PREFIX) }?.forEach { it.delete() }
        val stamp = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
        val zipFile = File(zipCacheDir, "$MULTI_ZIP_PREFIX${sessionDirs.size}_$stamp.zip")

        ZipOutputStream(BufferedOutputStream(FileOutputStream(zipFile))).use { zos ->
            for (sessionDir in sessionDirs.sortedBy { it.name }) {
                val files = sessionDir.listFiles()?.filter { it.isFile }?.sortedBy { it.name } ?: emptyList()
                for (file in files) {
                    zos.putNextEntry(ZipEntry("${sessionDir.name}/${file.name}"))
                    file.inputStream().use { input -> input.copyTo(zos) }
                    zos.closeEntry()
                }
            }
        }
        zipFile
    }

    private companion object {
        const val MULTI_ZIP_PREFIX = "sessions_"

        @OptIn(ExperimentalCoroutinesApi::class)
        val evaluationDispatcher = Dispatchers.IO.limitedParallelism(4)
    }
}
