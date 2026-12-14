package it.attendance100.mybicocca.data.observability

import com.google.common.truth.Truth.assertThat
import com.google.firebase.crashlytics.FirebaseCrashlytics
import dagger.Lazy
import io.mockk.clearMocks
import io.mockk.every
import io.mockk.mockk
import io.mockk.mockkStatic
import io.mockk.unmockkAll
import io.mockk.verify
import it.attendance100.mybicocca.core.observability.Journey
import it.attendance100.mybicocca.core.observability.Outcome
import it.attendance100.mybicocca.core.observability.Telemetry
import it.attendance100.mybicocca.domain.repository.ConnectivityRepository
import it.attendance100.mybicocca.domain.repository.PrivacySettingsRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Before
import org.junit.Test
import java.net.UnknownHostException

/**
 * Coverage for [TelemetryController]: it installs the sink and opens the app-start journey, and
 * keeps the uploader, Crashlytics and the facade's support code in step with the usage-data
 * choice, the diagnostic id and connectivity; going to the background sends what waits.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class TelemetryControllerTest {

    private val crashlytics: FirebaseCrashlytics = mockk(relaxed = true)

    private val usageData = MutableStateFlow(true)
    private val diagnosticId = MutableStateFlow("ABCDE12345")
    private val online = MutableStateFlow(true)
    private val repository: PrivacySettingsRepository = mockk {
        every { observeUsageDataEnabled() } returns usageData
        every { observeDiagnosticId() } returns diagnosticId
    }
    private val connectivity: ConnectivityRepository = mockk {
        every { observe() } returns online
    }
    private val posted = mutableListOf<String>()

    @Before
    fun setUp() {
        Telemetry.resetForTest()
        mockkStatic(FirebaseCrashlytics::class)
        every { FirebaseCrashlytics.getInstance() } returns crashlytics
    }

    @After
    fun tearDown() {
        Telemetry.resetForTest()
        unmockkAll()
    }

    private class Started(val controller: TelemetryController, val sink: AppTelemetrySink)

    /** Starts the controller on [backgroundScope], so its collectors end with the test. */
    private fun TestScope.startController(): Started {
        val scope = CoroutineScope(backgroundScope.coroutineContext + UnconfinedTestDispatcher(testScheduler))
        val uploader = TelemetryUploader({ body -> posted += body; true }, scope)
        val sink = AppTelemetrySink(uploader)
        return Started(TelemetryController(repository, Lazy { connectivity }, sink, uploader, scope).also { it.start() }, sink)
    }

    @Test
    fun `start installs the sink and opens the app-start journey`() = runTest {
        val started = startController()

        assertThat(Telemetry.sink).isSameInstanceAs(started.sink)
        assertThat(Telemetry.isOpen(Journey.APP_START)).isTrue()
    }

    @Test
    fun `the diagnostic id groups Crashlytics reports and is the support code`() = runTest {
        startController()

        assertThat(Telemetry.supportCode).isEqualTo("ABCDE-12345")
        verify { crashlytics.setUserId("ABCDE12345") }
        verify { crashlytics.setCustomKey("support_code", "ABCDE-12345") }
    }

    @Test
    fun `going to the background sends what waits, with the diagnostic id`() = runTest {
        val started = startController()
        Telemetry.screen("exams")

        started.controller.onStop(mockk())

        assertThat(posted.single()).contains("\"id\":\"ABCDE12345\"")
        assertThat(posted.single()).contains("\"name\":\"screen_view\"")
    }

    @Test
    fun `turning usage data off drops what waits and sends nothing more`() = runTest {
        val started = startController()
        Telemetry.screen("exams")
        clearMocks(crashlytics, answers = false)

        usageData.value = false
        diagnosticId.value = "7QW2MK9X4P"
        Telemetry.screen("library")
        started.controller.onStop(mockk())

        assertThat(posted).isEmpty()
        verify { crashlytics.setUserId("7QW2MK9X4P") }
        assertThat(Telemetry.supportCode).isEqualTo("7QW2M-K9X4P")
    }

    @Test
    fun `entries wait while offline and go out once back online`() = runTest {
        val started = startController()
        assertThat(started.sink.classify(UnknownHostException()).outcome).isEqualTo(Outcome.NETWORK)

        online.value = false
        Telemetry.screen("exams")
        started.controller.onStop(mockk())

        assertThat(started.sink.classify(UnknownHostException()).outcome).isEqualTo(Outcome.OFFLINE)
        assertThat(posted).isEmpty()

        online.value = true

        assertThat(posted).hasSize(1)
    }
}
