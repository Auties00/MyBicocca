package it.attendance100.mybicocca.data.observability

import it.attendance100.mybicocca.core.version.AppBuildInfo
import it.attendance100.mybicocca.core.observability.TelemetryLimits
import it.attendance100.mybicocca.di.ApplicationScope
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import javax.inject.Inject
import javax.inject.Singleton
import kotlin.coroutines.cancellation.CancellationException

/**
 * One entry of a [TelemetryBatch], as the relay reads it (`web/packages/relay/src/protocol.ts`):
 * a journey with its duration [ms], or an event, which has none.
 */
@Serializable
data class TelemetryEntry(
    val type: String,
    val name: String,
    val ms: Long? = null,
    val attributes: Map<String, String>,
)

/** What the app posts to the relay's telemetry endpoint. */
@Serializable
data class TelemetryBatch(
    val v: Int,
    val id: String,
    val platform: String,
    val app: String,
    val entries: List<TelemetryEntry>,
)

/**
 * Collects journeys and events and posts them to MyBicocca's relay in batches, as the web app
 * does: every [FLUSH_DELAY_MS], as soon as a batch is full, and when the app goes to the
 * background. The relay checks each entry against the telemetry catalog for Android and stores
 * it, grouped by the diagnostic id.
 *
 * Nothing is sent until [update] has said usage data is on and given the diagnostic id: what the
 * first moments of a cold start record waits for the preference, and is dropped if it is off.
 * Turning usage data off drops what waits. While offline, or when the relay can't be reached,
 * entries wait for the next try, up to [MAX_QUEUED], the oldest giving way.
 */
@Singleton
class TelemetryUploader @Inject constructor(
    private val transport: TelemetryTransport,
    @ApplicationScope private val scope: CoroutineScope,
) {
    private val lock = Any()
    private val queue = ArrayDeque<TelemetryEntry>()

    /** The usage-data choice, null until it has been read. */
    private var enabled: Boolean? = null
    private var diagnosticId: String? = null
    private var scheduled: Job? = null
    private val sending = Mutex()

    /** Whether the device is known to be offline, when sending would only fail. */
    @Volatile
    var offline: Boolean = false

    /** Applies the latest privacy state; called on every change. */
    fun update(usageDataEnabled: Boolean, diagnosticId: String) {
        synchronized(lock) {
            enabled = usageDataEnabled
            this.diagnosticId = diagnosticId
            if (!usageDataEnabled) queue.clear()
        }
        schedule()
    }

    /** Queues [entry], unless usage data is off or the relay would refuse its duration. */
    fun add(entry: TelemetryEntry) {
        val full = synchronized(lock) {
            if (enabled == false) return
            if (entry.ms != null && entry.ms !in 0..TelemetryLimits.MAX_DURATION_MS) return
            if (queue.size >= MAX_QUEUED) queue.removeFirst()
            queue.addLast(entry)
            queue.size >= TelemetryLimits.MAX_EVENTS_PER_BATCH
        }
        if (full) flushAsync() else schedule()
    }

    /** Sends what waits now, without waiting for it: as the app goes to the background, or comes back online. */
    fun flushAsync() {
        scope.launch { flush() }
    }

    /** Sends what waits, a batch at a time, until nothing does or a batch can't be sent. */
    suspend fun flush(): Unit = sending.withLock {
        while (true) {
            val (id, entries) = synchronized(lock) {
                val id = diagnosticId
                if (enabled != true || id == null || offline || queue.isEmpty()) return@withLock
                id to List(minOf(queue.size, TelemetryLimits.MAX_EVENTS_PER_BATCH)) { queue.removeFirst() }
            }
            val body = json.encodeToString(TelemetryBatch.serializer(), TelemetryBatch(VERSION, id, PLATFORM, appVersion, entries))
            val sent = try {
                transport.post(body)
            } catch (e: CancellationException) {
                requeue(entries)
                throw e
            } catch (e: Exception) {
                false
            }
            if (!sent) {
                requeue(entries)
                return@withLock
            }
        }
    }

    /** Puts [entries] back at the front, unless usage data was turned off meanwhile. */
    private fun requeue(entries: List<TelemetryEntry>) {
        synchronized(lock) {
            if (enabled == false) return
            entries.asReversed().forEach(queue::addFirst)
            while (queue.size > MAX_QUEUED) queue.removeLast()
        }
    }

    /** Flushes in [FLUSH_DELAY_MS] unless a flush is already due. */
    private fun schedule() {
        synchronized(lock) {
            if (queue.isEmpty() || scheduled?.isActive == true) return
            scheduled = scope.launch {
                delay(FLUSH_DELAY_MS)
                flush()
            }
        }
    }

    companion object {
        /** How long entries wait to go out together, as on the web. */
        const val FLUSH_DELAY_MS = 30_000L

        /** The most entries kept while they can't be sent: ten batches. */
        const val MAX_QUEUED = 10 * TelemetryLimits.MAX_EVENTS_PER_BATCH

        const val VERSION = 1

        /** The catalog's name for this platform. */
        const val PLATFORM = "android"

        /** The version name, in the characters the relay accepts for it. */
        val appVersion: String = AppBuildInfo.versionName.filter { it.isLetterOrDigit() || it in ".+-" }.take(32).ifEmpty { "unknown" }

        /** Event entries carry no `ms`: nulls are left out, as the relay refuses unknown or null keys. */
        val json = Json { explicitNulls = false }
    }
}
