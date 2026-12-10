package it.attendance100.mybicocca.core.observability

import com.google.common.truth.Truth.assertThat
import org.junit.After
import org.junit.Assert.assertThrows
import org.junit.Before
import org.junit.Test
import java.io.IOException
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlin.coroutines.cancellation.CancellationException

/**
 * Coverage for the [Telemetry] facade against a recording sink: how journeys end (ok, failed,
 * cancelled), that journeys are sent once, when they end, the open journeys app start and first content, which caught
 * errors become non-fatals, and that nothing breaks without a sink or with a failing one.
 */
class TelemetryTest {

    private data class Recorded(val name: String, val ms: Long, val attributes: Map<String, String>)

    private class FakeSink : TelemetrySink {
        val journeys = mutableListOf<Recorded>()
        val events = mutableListOf<Pair<String, Map<String, String>>>()
        val breadcrumbs = mutableListOf<String>()
        val nonFatals = mutableListOf<Pair<ErrorInfo, String>>()
        var classification = ErrorInfo(Outcome.UNKNOWN, Service.NONE)

        override fun journey(name: String, ms: Long, attributes: Map<String, String>) {
            journeys += Recorded(name, ms, attributes)
        }

        override fun event(name: String, attributes: Map<String, String>) {
            events += name to attributes
        }

        override fun breadcrumb(message: String) {
            breadcrumbs += message
        }

        override fun nonFatal(info: ErrorInfo, where: String, cause: Throwable) {
            nonFatals += info to where
        }

        override fun classify(cause: Throwable): ErrorInfo = classification
    }

    private lateinit var sink: FakeSink

    @Before
    fun setUp() {
        Telemetry.resetForTest()
        sink = FakeSink()
        Telemetry.sink = sink
    }

    @After
    fun tearDown() {
        Telemetry.resetForTest()
    }

    @Test
    fun `trace returns the block's value and ends the journey ok`() {
        val value = Telemetry.trace(Journey.EXAM_BOOK) { 42 }

        assertThat(value).isEqualTo(42)
        val journey = sink.journeys.single()
        assertThat(journey.name).isEqualTo("exam_book")
        assertThat(journey.attributes).containsEntry(Attr.OUTCOME, "ok")
    }

    @Test
    fun `trace carries the given attributes`() {
        Telemetry.trace(Journey.SIGN_IN, Attr.CAREER_PICK to "yes") {}

        assertThat(sink.journeys.single().attributes)
            .containsExactly(Attr.CAREER_PICK, "yes", Attr.OUTCOME, "ok")
    }

    @Test
    fun `a journey is sent once it ends, with how long it took`() {
        var now = 1_000L
        Telemetry.clock = { now }
        val span = Telemetry.start(Journey.EXAM_BOOK)
        now = 1_250L

        assertThat(sink.journeys).isEmpty()
        span.stop(Outcome.OK)

        assertThat(sink.journeys.single()).isEqualTo(Recorded("exam_book", 250, mapOf(Attr.OUTCOME to "ok")))
    }

    @Test
    fun `record sends a journey timed elsewhere, without a breadcrumb`() {
        Telemetry.record(Journey.REQUEST, 120, Outcome.NOT_FOUND, Attr.SERVICE to "esse3")

        assertThat(sink.journeys.single()).isEqualTo(
            Recorded("request", 120, mapOf(Attr.SERVICE to "esse3", Attr.OUTCOME to "not_found")),
        )
        assertThat(sink.breadcrumbs).isEmpty()
    }

    @Test
    fun `trace rethrows a failure and ends the journey with its outcome`() {
        sink.classification = ErrorInfo(Outcome.NETWORK, Service.ESSE3)
        val failure = IOException("boom")

        val thrown = assertThrows(IOException::class.java) {
            Telemetry.trace(Journey.EXAM_CANCEL) { throw failure }
        }

        assertThat(thrown).isSameInstanceAs(failure)
        val journey = sink.journeys.single()
        assertThat(journey.attributes).containsEntry(Attr.OUTCOME, "network")
    }

    @Test
    fun `a cancelled trace ends cancelled whatever the sink would classify`() {
        sink.classification = ErrorInfo(Outcome.UNKNOWN, Service.NONE)

        assertThrows(CancellationException::class.java) {
            Telemetry.trace(Journey.LIBRARY_BOOK) { throw CancellationException("left") }
        }

        assertThat(sink.journeys.single().attributes).containsEntry(Attr.OUTCOME, "cancelled")
    }

    @Test
    fun `a span stops once and ignores attributes after stopping`() {
        val span = Telemetry.start(Journey.FORUM_POST)

        span.stop(Outcome.OK)
        span.stop(Outcome.UNKNOWN)
        span.fail(IllegalStateException())
        span.attribute(Attr.SOURCE, "cache")

        val journey = sink.journeys.single()
        assertThat(span.isStopped).isTrue()
        assertThat(journey.attributes).containsExactly(Attr.OUTCOME, "ok")
    }

    @Test
    fun `stopping a span leaves a breadcrumb with the journey and outcome`() {
        Telemetry.start(Journey.QUIZ_SUBMIT).stop(Outcome.REJECTED)

        assertThat(sink.breadcrumbs.single()).startsWith("quiz_submit rejected ")
    }

    @Test
    fun `begin keeps one span per journey until finish ends it`() {
        val first = Telemetry.begin(Journey.APP_START)
        val second = Telemetry.begin(Journey.APP_START)

        assertThat(second).isSameInstanceAs(first)
        assertThat(sink.journeys).isEmpty()
        assertThat(Telemetry.isOpen(Journey.APP_START)).isTrue()

        Telemetry.finish(Journey.APP_START, Outcome.OK, Source.NETWORK)

        assertThat(Telemetry.isOpen(Journey.APP_START)).isFalse()
        val journey = sink.journeys.single()
        assertThat(journey.attributes).containsExactly(Attr.SOURCE, "network", Attr.OUTCOME, "ok")
    }

    @Test
    fun `finish without an open journey does nothing`() {
        Telemetry.finish(Journey.FIRST_CONTENT, Outcome.OK)

        assertThat(sink.journeys).isEmpty()
        assertThat(sink.breadcrumbs).isEmpty()
    }

    @Test
    fun `firstContent ends app start with its source and first content once`() {
        Telemetry.begin(Journey.APP_START)
        Telemetry.begin(Journey.FIRST_CONTENT)

        Telemetry.firstContent(Source.CACHE)
        Telemetry.firstContent(Source.NETWORK)

        val (appStart, firstContent) = sink.journeys
        assertThat(appStart.name).isEqualTo("app_start")
        assertThat(appStart.attributes).containsExactly(Attr.SOURCE, "cache", Attr.OUTCOME, "ok")
        assertThat(firstContent.name).isEqualTo("first_content")
        assertThat(firstContent.attributes).containsExactly(Attr.OUTCOME, "ok")
        assertThat(Telemetry.isOpen(Journey.APP_START)).isFalse()
        assertThat(Telemetry.isOpen(Journey.FIRST_CONTENT)).isFalse()
    }

    @Test
    fun `screen remembers the screen and logs a screen view`() {
        Telemetry.screen("exams")

        assertThat(Telemetry.currentScreen).isEqualTo("exams")
        assertThat(sink.events.single()).isEqualTo("screen_view" to mapOf(Attr.SCREEN to "exams"))
        assertThat(sink.breadcrumbs.single()).isEqualTo("screen exams")
    }

    @Test
    fun `handled counts the error and leaves a breadcrumb at the current screen`() {
        Telemetry.screen("library")
        sink.events.clear()
        sink.breadcrumbs.clear()
        sink.classification = ErrorInfo(Outcome.OFFLINE, Service.AFFLUENCES)

        Telemetry.handled(IOException("no route"))

        assertThat(sink.events.single()).isEqualTo(
            "handled_error" to mapOf(
                Attr.OUTCOME to "offline",
                Attr.SERVICE to "affluences",
                Attr.SCREEN to "library",
            ),
        )
        assertThat(sink.breadcrumbs.single()).isEqualTo("error offline affluences at library")
        assertThat(sink.nonFatals).isEmpty()
    }

    @Test
    fun `only bug and outage kinds become non-fatals`() {
        val reported = Outcome.entries.filter { outcome ->
            sink.nonFatals.clear()
            sink.classification = ErrorInfo(outcome, Service.ESSE3)
            Telemetry.handled(RuntimeException(), where = "exams")
            sink.nonFatals.isNotEmpty()
        }

        assertThat(reported).containsExactly(
            Outcome.DECODE,
            Outcome.UNKNOWN,
            Outcome.UNAVAILABLE,
            Outcome.RELAY,
        )
        assertThat(sink.events).hasSize(Outcome.entries.size)
    }

    @Test
    fun `a non-fatal names where it happened`() {
        sink.classification = ErrorInfo(Outcome.DECODE, Service.MOODLE)

        Telemetry.handled(RuntimeException(), where = "course_detail")

        assertThat(sink.nonFatals.single())
            .isEqualTo(ErrorInfo(Outcome.DECODE, Service.MOODLE) to "course_detail")
    }

    @Test
    fun `handled ignores cancellations`() {
        Telemetry.handled(CancellationException("navigated away"))

        assertThat(sink.events).isEmpty()
        assertThat(sink.breadcrumbs).isEmpty()
        assertThat(sink.nonFatals).isEmpty()
    }

    @Test
    fun `outcomeOf asks the sink except for cancellations`() {
        sink.classification = ErrorInfo(Outcome.AUTH, Service.MOODLE)

        assertThat(Telemetry.outcomeOf(IllegalStateException())).isEqualTo(Outcome.AUTH)
        assertThat(Telemetry.outcomeOf(CancellationException())).isEqualTo(Outcome.CANCELLED)
    }

    @Test
    fun `without a sink every call is a no-op that still times the journey`() {
        Telemetry.sink = null

        val value = Telemetry.trace(Journey.MENSA_ORDER) { "done" }
        val span = Telemetry.begin(Journey.APP_START)
        Telemetry.firstContent(Source.MEMORY)
        Telemetry.screen("mensa")
        Telemetry.breadcrumb("hello")
        Telemetry.handled(IllegalStateException())

        assertThat(value).isEqualTo("done")
        assertThat(span.isStopped).isTrue()
        assertThat(Telemetry.currentScreen).isEqualTo("mensa")
        assertThat(Telemetry.outcomeOf(IOException())).isEqualTo(Outcome.NETWORK)
        assertThat(Telemetry.outcomeOf(IllegalStateException())).isEqualTo(Outcome.UNKNOWN)
    }

    @Test
    fun `a failing sink never breaks the caller`() {
        Telemetry.sink = object : TelemetrySink {
            override fun journey(name: String, ms: Long, attributes: Map<String, String>) = error("sdk down")
            override fun event(name: String, attributes: Map<String, String>) = error("sdk down")
            override fun breadcrumb(message: String) = error("sdk down")
            override fun nonFatal(info: ErrorInfo, where: String, cause: Throwable) = error("sdk down")
            override fun classify(cause: Throwable): ErrorInfo = error("sdk down")
        }

        val value = Telemetry.trace(Journey.PAYMENT_START) { 7 }
        Telemetry.screen("payments")
        Telemetry.handled(IOException())

        assertThat(value).isEqualTo(7)
        assertThat(Telemetry.outcomeOf(IOException())).isEqualTo(Outcome.NETWORK)
    }

    @Test
    fun `an app start the UI follows only much later is set apart as cancelled`() {
        var now = 0L
        Telemetry.clock = { now }
        Telemetry.begin(Journey.APP_START)
        now = Telemetry.APP_START_MAX_MS + 1

        Telemetry.firstContent(Source.CACHE)

        assertThat(sink.journeys.single().attributes).containsEntry(Attr.OUTCOME, "cancelled")
    }

    @Test
    fun `an app start within the limit ends ok`() {
        var now = 0L
        Telemetry.clock = { now }
        Telemetry.begin(Journey.APP_START)
        now = Telemetry.APP_START_MAX_MS

        Telemetry.firstContent(Source.NETWORK)

        assertThat(sink.journeys.single().attributes).containsEntry(Attr.OUTCOME, "ok")
    }

    @Test
    fun `a coroutine timeout is a timeout, not a cancellation`() {
        val timeout = runCatching {
            runBlocking { withTimeout(1) { delay(1_000) } }
        }.exceptionOrNull()!!

        assertThat(Telemetry.outcomeOf(timeout)).isEqualTo(Outcome.TIMEOUT)
        Telemetry.handled(timeout, "calendar")
        assertThat(sink.events.single().first).isEqualTo("handled_error")
    }
}
