package it.attendance100.mybicocca.data.observability

import com.google.common.truth.Truth.assertThat
import com.google.firebase.crashlytics.FirebaseCrashlytics
import io.mockk.every
import io.mockk.mockk
import io.mockk.mockkStatic
import io.mockk.slot
import io.mockk.unmockkAll
import io.mockk.verify
import it.attendance100.mybicocca.core.observability.ErrorInfo
import it.attendance100.mybicocca.core.observability.Outcome
import it.attendance100.mybicocca.core.observability.Service
import org.junit.After
import org.junit.Before
import org.junit.Test

/**
 * Coverage for [AppTelemetrySink]: journeys and events go to the uploader as relay entries,
 * breadcrumbs and non-fatals to Crashlytics only while it collects, a non-fatal never carries the
 * original error, and a failing Crashlytics never reaches the caller.
 */
class AppTelemetrySinkTest {

    private val uploader: TelemetryUploader = mockk(relaxed = true)
    private val crashlytics: FirebaseCrashlytics = mockk(relaxed = true)
    private val sink = AppTelemetrySink(uploader)

    @Before
    fun setUp() {
        mockkStatic(FirebaseCrashlytics::class)
        every { FirebaseCrashlytics.getInstance() } returns crashlytics
        every { crashlytics.isCrashlyticsCollectionEnabled } returns true
    }

    @After
    fun tearDown() {
        unmockkAll()
    }

    @Test
    fun `a journey becomes a relay entry with its duration`() {
        sink.journey("exam_book", 812, mapOf("outcome" to "ok"))

        verify { uploader.add(TelemetryEntry("journey", "exam_book", 812, mapOf("outcome" to "ok"))) }
    }

    @Test
    fun `an event becomes a relay entry without a duration`() {
        sink.event("screen_view", mapOf("screen" to "exams"))

        verify { uploader.add(TelemetryEntry("event", "screen_view", null, mapOf("screen" to "exams"))) }
    }

    @Test
    fun `breadcrumbs and non-fatals reach Crashlytics only while it collects`() {
        sink.breadcrumb("screen exams")
        every { crashlytics.isCrashlyticsCollectionEnabled } returns false
        sink.breadcrumb("screen library")
        sink.nonFatal(ErrorInfo(Outcome.DECODE, Service.ESSE3), "exams", RuntimeException())

        verify(exactly = 1) { crashlytics.log(any()) }
        verify { crashlytics.log("screen exams") }
        verify(exactly = 0) { crashlytics.recordException(any()) }
    }

    @Test
    fun `a non-fatal carries the kind and place, never the error's message`() {
        val recorded = slot<Throwable>()
        every { crashlytics.recordException(capture(recorded)) } returns Unit

        sink.nonFatal(ErrorInfo(Outcome.DECODE, Service.MOODLE), "course_detail", IllegalStateException("alice's grade"))

        assertThat(recorded.captured.message).isEqualTo("decode moodle at course_detail")
        assertThat(recorded.captured.cause).isNull()
    }

    @Test
    fun `a failing Crashlytics never reaches the caller`() {
        every { FirebaseCrashlytics.getInstance() } throws IllegalStateException("no google-services.json")

        sink.breadcrumb("screen exams")
        sink.nonFatal(ErrorInfo(Outcome.UNKNOWN, Service.NONE), "exams", RuntimeException())
    }
}
