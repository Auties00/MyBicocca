package it.attendance100.mybicocca.core.observability

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.core.state.SyncStatus
import org.junit.After
import org.junit.Before
import org.junit.Test
import java.io.IOException

/**
 * The rules of a screen's content timing: memory when the content was there on opening, cache or
 * network when it arrives later, the refresh's error when it fails first, cancelled when the
 * screen leaves first, and only the first decision counting. Also how each decision ends a span.
 */
class ScreenContentTrackerTest {

    private class FakeSink : TelemetrySink {
        val journeys = mutableListOf<Map<String, String>>()

        override fun journey(name: String, ms: Long, attributes: Map<String, String>) {
            journeys += attributes
        }
        override fun event(name: String, attributes: Map<String, String>) = Unit
        override fun breadcrumb(message: String) = Unit
        override fun nonFatal(info: ErrorInfo, where: String, cause: Throwable) = Unit
        override fun classify(cause: Throwable): ErrorInfo = ErrorInfo(Outcome.NETWORK, Service.ESSE3)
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
    fun `content already there on opening came from memory`() {
        val tracker = ScreenContentTracker(cached = true)

        assertThat(tracker.update(loaded = true, sync = SyncStatus.Refreshing))
            .isEqualTo(ScreenContentEnd.Shown(Source.MEMORY))
        assertThat(tracker.isSettled).isTrue()
    }

    @Test
    fun `content arriving later came from the cache for a Room-backed screen`() {
        val tracker = ScreenContentTracker(cached = true)

        assertThat(tracker.update(loaded = false, sync = SyncStatus.Idle)).isNull()
        assertThat(tracker.update(loaded = false, sync = SyncStatus.Refreshing)).isNull()
        assertThat(tracker.update(loaded = true, sync = SyncStatus.Refreshing))
            .isEqualTo(ScreenContentEnd.Shown(Source.CACHE))
    }

    @Test
    fun `content arriving later came from the network otherwise`() {
        val tracker = ScreenContentTracker(cached = false)

        assertThat(tracker.update(loaded = false, sync = SyncStatus.Refreshing)).isNull()
        assertThat(tracker.update(loaded = true, sync = SyncStatus.Idle))
            .isEqualTo(ScreenContentEnd.Shown(Source.NETWORK))
    }

    @Test
    fun `a refresh failing before any content ends the visit with its error`() {
        val cause = IOException("offline")
        val tracker = ScreenContentTracker(cached = false)

        assertThat(tracker.update(loaded = false, sync = SyncStatus.Refreshing)).isNull()
        assertThat(tracker.update(loaded = false, sync = SyncStatus.Failed(cause)))
            .isEqualTo(ScreenContentEnd.Failed(cause))
    }

    @Test
    fun `content wins over a failed refresh`() {
        val tracker = ScreenContentTracker(cached = false)

        assertThat(tracker.update(loaded = false, sync = SyncStatus.Refreshing)).isNull()
        assertThat(tracker.update(loaded = true, sync = SyncStatus.Failed(IOException())))
            .isEqualTo(ScreenContentEnd.Shown(Source.NETWORK))
    }

    @Test
    fun `a screen without a refresh state waits for its content`() {
        val tracker = ScreenContentTracker(cached = false)

        assertThat(tracker.update(loaded = false, sync = null)).isNull()
        assertThat(tracker.update(loaded = true, sync = null))
            .isEqualTo(ScreenContentEnd.Shown(Source.NETWORK))
    }

    @Test
    fun `leaving before the content is cancelled`() {
        val tracker = ScreenContentTracker(cached = false)
        tracker.update(loaded = false, sync = SyncStatus.Refreshing)

        assertThat(tracker.leave()).isEqualTo(ScreenContentEnd.Left)
    }

    @Test
    fun `only the first decision counts`() {
        val tracker = ScreenContentTracker(cached = false)
        tracker.update(loaded = false, sync = SyncStatus.Failed(IOException()))

        assertThat(tracker.update(loaded = true, sync = SyncStatus.Idle)).isNull()
        assertThat(tracker.leave()).isNull()
    }

    @Test
    fun `shown ends the span ok with its source`() {
        val span = Telemetry.start(Journey.SCREEN_CONTENT)

        span.end(ScreenContentEnd.Shown(Source.CACHE))

        assertThat(sink.journeys.single()).containsExactly(Attr.SOURCE, "cache", Attr.OUTCOME, "ok")
    }

    @Test
    fun `failed ends the span with the error's outcome and left with cancelled`() {
        val failed = Telemetry.start(Journey.SCREEN_CONTENT)
        val left = Telemetry.start(Journey.SCREEN_CONTENT)

        failed.end(ScreenContentEnd.Failed(IOException()))
        left.end(ScreenContentEnd.Left)

        assertThat(sink.journeys[0]).containsEntry(Attr.OUTCOME, "network")
        assertThat(sink.journeys[0]).doesNotContainKey(Attr.SOURCE)
        assertThat(sink.journeys[1]).containsEntry(Attr.OUTCOME, "cancelled")
    }
}
