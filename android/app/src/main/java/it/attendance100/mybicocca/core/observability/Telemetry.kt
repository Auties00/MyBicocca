package it.attendance100.mybicocca.core.observability

import android.os.SystemClock
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.TimeoutCancellationException
import kotlin.coroutines.cancellation.CancellationException

/** What an error amounts to, with nothing of its message: safe to send as is. */
data class ErrorInfo(val outcome: Outcome, val service: Service)

/**
 * Where telemetry goes. The one in the data layer sends journeys and events to MyBicocca's relay
 * and breadcrumbs and non-fatals to Crashlytics, applying the user's privacy choices; this side
 * only decides what is worth sending, and never sends free text.
 */
interface TelemetrySink {
    /** A journey that ended, [ms] after it started; dropped while usage data is off. */
    fun journey(name: String, ms: Long, attributes: Map<String, String>)

    /** A one-off event, dropped while usage data is off. */
    fun event(name: String, attributes: Map<String, String>)

    /** A line of the log attached to crash and non-fatal reports, dropped while crash reports are off. */
    fun breadcrumb(message: String)

    /** Reports a caught error as a non-fatal, carrying only [info], [where] and the stack frames of [cause]. */
    fun nonFatal(info: ErrorInfo, where: String, cause: Throwable)

    /** Reduces [cause] to what may be sent about it. */
    fun classify(cause: Throwable): ErrorInfo
}

/**
 * A journey being timed. It always exists, even with no sink or with usage data off, so call
 * sites never branch on telemetry: it goes to whichever sink is installed when it stops, and to
 * none when there is none. Stopping is idempotent, so `finally` blocks may stop a span a happy
 * path already stopped.
 */
class Span internal constructor(
    val journey: Journey,
    private val startedAt: Long,
) {
    @Volatile
    private var stopped = false

    private val attributes = LinkedHashMap<String, String>()

    /** Sets [key] to [value]; both must come from [Attr] and the catalog's enums. */
    fun attribute(key: String, value: String): Span {
        synchronized(attributes) { if (!stopped) attributes[key] = value }
        return this
    }

    /** Ends the journey with [outcome]. */
    fun stop(outcome: Outcome) {
        val sent = synchronized(attributes) {
            if (stopped) return
            stopped = true
            attributes[Attr.OUTCOME] = outcome.id
            attributes.toMap()
        }
        val ms = Telemetry.clock() - startedAt
        runCatching { Telemetry.sink?.journey(journey.id, ms, sent) }
        Telemetry.breadcrumb("${journey.id} ${outcome.id} ${ms}ms")
    }

    /** Ends the journey with the outcome [cause] maps to: cancelled for a cancellation. */
    fun fail(cause: Throwable) = stop(Telemetry.outcomeOf(cause))

    /** Whether [stop] or [fail] already ran. */
    val isStopped: Boolean get() = stopped

    /** How long ago the journey started. */
    internal val ageMs: Long get() = Telemetry.clock() - startedAt
}

/**
 * The app's one way to report journeys, screens, breadcrumbs and caught errors, shaped like
 * [UnknownValues]: a static object with a [sink] the application installs at start-up, so
 * nothing needs injecting and nothing happens without one (unit tests, the crash process).
 *
 * Only names from [Journey], [TelemetryEvent] and [Attr] and values from the catalog's enums go
 * out: never a route's arguments, a server's message, or anything typed by the user.
 */
object Telemetry {

    @Volatile
    var sink: TelemetrySink? = null

    /** The last screen [screen] reported, for errors reported on its behalf. */
    @Volatile
    var currentScreen: String = "unknown"
        private set

    /**
     * The support code the user can quote in a bug report, set by the data layer once the
     * diagnostic id is known; null until then and in the crash process.
     */
    @Volatile
    var supportCode: String? = null

    /** Journeys that outlive the code that started them, keyed by journey: app start, first content. */
    private val open = ConcurrentHashMap<Journey, Span>()

    /** Starts timing [journey]. */
    fun start(journey: Journey): Span = Span(journey, clock())

    /**
     * Records a [journey] timed elsewhere, that took [ms] and ended with [outcome], without the
     * breadcrumb a [Span] leaves: for journeys too frequent to be worth one each, such as requests.
     */
    fun record(journey: Journey, ms: Long, outcome: Outcome, vararg attributes: Pair<String, String>) {
        runCatching { sink?.journey(journey.id, ms, mapOf(*attributes, Attr.OUTCOME to outcome.id)) }
    }

    /**
     * Times [block] as [journey]: ok when it returns, the error's outcome when it throws (the
     * error is rethrown untouched), cancelled when its coroutine is cancelled. [attributes] are
     * set before [block] runs.
     */
    inline fun <T> trace(
        journey: Journey,
        vararg attributes: Pair<String, String>,
        block: () -> T,
    ): T {
        val span = start(journey)
        attributes.forEach { (key, value) -> span.attribute(key, value) }
        return try {
            block().also { span.stop(Outcome.OK) }
        } catch (cause: Throwable) {
            span.fail(cause)
            throw cause
        }
    }

    /**
     * Starts [journey] unless it is already open, and keeps it until [finish] ends it. For the
     * journeys whose start and end are far apart: [Journey.APP_START] and [Journey.FIRST_CONTENT].
     */
    fun begin(journey: Journey): Span = open.getOrPut(journey) { start(journey) }

    /** Whether [begin] opened [journey] and nothing finished it yet. */
    fun isOpen(journey: Journey): Boolean = open.containsKey(journey)

    /** Ends the open [journey], if any, with [outcome] and, when given, where its content came from. */
    fun finish(journey: Journey, outcome: Outcome, source: Source? = null) {
        val span = open.remove(journey) ?: return
        // A process started for background work (a worker, a notification) opens the app start
        // too; when the UI only follows much later, that wait is not a slow start, so such a start
        // is set apart rather than counted.
        val late = journey == Journey.APP_START && span.ageMs > APP_START_MAX_MS
        source?.let { span.attribute(Attr.SOURCE, it.id) }
        span.stop(if (late && outcome == Outcome.OK) Outcome.CANCELLED else outcome)
    }

    /**
     * The first calendar content is on screen: ends the app start and, after a sign-in, the
     * first-content journey. Later calls do nothing.
     */
    fun firstContent(source: Source) {
        finish(Journey.APP_START, Outcome.OK, source)
        finish(Journey.FIRST_CONTENT, Outcome.OK)
    }

    /** A screen was opened; [name] is its fixed name from the route-name mapping, never its route. */
    fun screen(name: String) {
        currentScreen = name
        breadcrumb("screen $name")
        runCatching { sink?.event(TelemetryEvent.SCREEN_VIEW.id, mapOf(Attr.SCREEN to name)) }
    }

    /** Adds [message] to the log sent with the next crash or non-fatal; it must hold no personal data. */
    fun breadcrumb(message: String) {
        runCatching { sink?.breadcrumb(message) }
    }

    /**
     * Reports an error the app caught at [where] (a fixed name such as a screen's). It always
     * leaves a breadcrumb and counts a handled_error event; only the kinds that point at a bug or
     * an outage ([reportsAsNonFatal]) also become non-fatals. Cancellations are ignored.
     */
    fun handled(cause: Throwable, where: String = currentScreen) {
        if (cause is CancellationException && cause !is TimeoutCancellationException) return
        val sink = sink ?: return
        runCatching {
            val info = sink.classify(cause)
            sink.breadcrumb("error ${info.outcome.id} ${info.service.id} at $where")
            sink.event(
                TelemetryEvent.HANDLED_ERROR.id,
                mapOf(
                    Attr.OUTCOME to info.outcome.id,
                    Attr.SERVICE to info.service.id,
                    Attr.SCREEN to where,
                ),
            )
            if (reportsAsNonFatal(info.outcome)) sink.nonFatal(info, where, cause)
        }
    }

    /** The outcome [cause] maps to, through the sink when one is installed. */
    fun outcomeOf(cause: Throwable): Outcome = when {
        // A withTimeout running out is a cancellation to coroutines, but a timeout to the user.
        cause is TimeoutCancellationException -> Outcome.TIMEOUT
        cause is CancellationException -> Outcome.CANCELLED
        else -> sink?.let { runCatching { it.classify(cause).outcome }.getOrNull() }
            ?: fallbackOutcome(cause)
    }

    /**
     * Expected failures (no connection, wrong password, a request the server turned down) are
     * counted, not reported: a non-fatal for each would bury the ones that need a fix.
     */
    internal fun reportsAsNonFatal(outcome: Outcome): Boolean = when (outcome) {
        Outcome.DECODE, Outcome.UNKNOWN, Outcome.UNAVAILABLE, Outcome.RELAY -> true
        else -> false
    }

    private fun fallbackOutcome(cause: Throwable): Outcome =
        if (cause is IOException) Outcome.NETWORK else Outcome.UNKNOWN

    /** Milliseconds since boot; replaced in tests, where the Android clock always reads zero. */
    @Volatile
    internal var clock: () -> Long = { SystemClock.elapsedRealtime() }

    /** The longest an app start may take before it counts as a background start; see [finish]. */
    internal const val APP_START_MAX_MS = 60_000L

    internal fun resetForTest() {
        open.clear()
        clock = { SystemClock.elapsedRealtime() }
        sink = null
        currentScreen = "unknown"
        supportCode = null
    }
}
