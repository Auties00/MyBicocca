package it.attendance100.mybicocca.ui.screen.onboarding

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.data.auth.ElearningAuthenticator
import it.attendance100.mybicocca.data.auth.MoodleAuthCallback
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test
import kotlin.io.encoding.Base64

@OptIn(ExperimentalCoroutinesApi::class)
class OnboardingViewModelTest {

    private val dispatcher = StandardTestDispatcher()

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun createViewModel(): Pair<OnboardingViewModel, MoodleAuthCallback> {
        val authenticator = ElearningAuthenticator()
        val callback = MoodleAuthCallback(authenticator)
        return OnboardingViewModel(authenticator, callback) to callback
    }

    @Test
    fun `first launch flow starts on welcome and normalizes short campus username`() = runTest {
        val (vm, _) = createViewModel()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Welcome)

        vm.nextStep()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.AccountSetup)

        vm.setEmail("m.rossi")
        vm.nextStep()

        assertThat(vm.uiState.value.normalizedEmail).isEqualTo("m.rossi@campus.unimib.it")
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Esse3)
    }

    @Test
    fun `invalid non-campus email blocks advancing and flags error`() = runTest {
        val (vm, _) = createViewModel()
        vm.nextStep()
        vm.setEmail("mario@gmail.com")

        vm.nextStep()

        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.AccountSetup)
        assertThat(vm.uiState.value.emailError).isTrue()
    }

    @Test
    fun `launching elearning opens custom tab and callback marks service connected`() = runTest(dispatcher) {
        val (vm, callback) = createViewModel()
        runCurrent()

        vm.launchElearningBrowserLogin()
        val event = vm.events.first()
        assertThat(event).isInstanceOf(OnboardingEvent.OpenCustomTab::class.java)
        assertThat((event as OnboardingEvent.OpenCustomTab).url).contains("urlscheme=mybicocca")
        assertThat(vm.uiState.value.elearningState).isEqualTo(ServiceConnectionState.AwaitingAction)

        val token = Base64.encode("sig:::ws-tok:::priv-tok".encodeToByteArray())
        assertThat(callback.deliverCallbackUri("mybicocca://token=$token")).isTrue()
        advanceUntilIdle()

        assertThat(vm.uiState.value.elearningState).isEqualTo(ServiceConnectionState.Connected)
    }

    @Test
    fun `optional services can be skipped to reach completion`() = runTest {
        val (vm, _) = createViewModel()
        vm.nextStep()
        vm.setEmail("m.rossi@campus.unimib.it")
        vm.nextStep()
        vm.nextStep()
        vm.nextStep()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Affluences)

        vm.skipAffluences()
        assertThat(vm.uiState.value.affluencesState).isEqualTo(ServiceConnectionState.Skipped)
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Mensa)

        vm.skipMensa()
        assertThat(vm.uiState.value.mensaState).isEqualTo(ServiceConnectionState.Skipped)
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Complete)
    }

    @Test
    fun `add account mode uses streamlined four-step flow`() = runTest {
        val (vm, _) = createViewModel()
        vm.configure(OnboardingMode.AddAccount)

        assertThat(vm.uiState.value.steps).containsExactly(
            OnboardingStep.AccountSetup,
            OnboardingStep.Esse3,
            OnboardingStep.Elearning,
            OnboardingStep.OptionalServices,
        ).inOrder()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.AccountSetup)
    }
}
