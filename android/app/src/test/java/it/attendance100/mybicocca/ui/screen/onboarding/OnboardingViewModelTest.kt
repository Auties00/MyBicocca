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
    fun `account setup progresses through front and back card stages with partial progress and custom fields`() = runTest(dispatcher) {
        val (vm, _) = createViewModel()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Welcome)

        vm.nextStep()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.AccountSetup)
        assertThat(vm.uiState.value.accountSetupStage).isEqualTo(AccountSetupStage.Front)
        assertThat(vm.uiState.value.currentSegmentFill).isWithin(0.01f).of(0.5f)

        // Custom name with blank input blocks flipping to Back until filled.
        vm.setFirstNameSource(ProfileFieldSource.Custom)
        vm.nextStep()
        assertThat(vm.uiState.value.accountSetupStage).isEqualTo(AccountSetupStage.Front)

        vm.setCustomFirstName("Mario")
        vm.setCustomLastName("Rossi")
        assertThat(vm.uiState.value.profileCard.customDisplayName).isEqualTo("Mario Rossi")

        vm.nextStep()
        assertThat(vm.uiState.value.accountSetupStage).isEqualTo(AccountSetupStage.Back)
        assertThat(vm.uiState.value.currentSegmentFill).isWithin(0.01f).of(1f)

        vm.previousStep()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.AccountSetup)
        assertThat(vm.uiState.value.accountSetupStage).isEqualTo(AccountSetupStage.Front)
        assertThat(vm.uiState.value.currentSegmentFill).isWithin(0.01f).of(0.5f)

        vm.nextStep()
        vm.setCustomPhotoUri("content://media/picker/photo_1")
        assertThat(vm.uiState.value.profileCard.photoSource).isEqualTo(ProfileFieldSource.Custom)

        vm.setEmail("m.rossi")
        vm.nextStep()

        assertThat(vm.uiState.value.normalizedEmail).isEqualTo("m.rossi@campus.unimib.it")
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.AccountProtection)
        assertThat(vm.uiState.value.protectionStage).isEqualTo(ProtectionStage.AskLock)
    }

    @Test
    fun `custom domain email is preserved while malformed email blocks advancing from back of card`() = runTest(dispatcher) {
        val (vm, _) = createViewModel()
        vm.nextStep()
        vm.nextStep()
        assertThat(vm.uiState.value.accountSetupStage).isEqualTo(AccountSetupStage.Back)

        vm.setEmail("mario@invalid")
        vm.nextStep()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.AccountSetup)
        assertThat(vm.uiState.value.emailError).isTrue()

        vm.setEmail("mario.rossi@unimib.it")
        vm.nextStep()
        assertThat(vm.uiState.value.emailError).isFalse()
        assertThat(vm.uiState.value.normalizedEmail).isEqualTo("mario.rossi@unimib.it")
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.AccountProtection)
    }

    @Test
    fun `account protection progresses through lock, timeout, and private screen with partial segment fill and back support`() = runTest(dispatcher) {
        val (vm, _) = createViewModel()
        vm.nextStep()
        vm.nextStep()
        vm.setEmail("m.rossi")
        vm.nextStep()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.AccountProtection)
        assertThat(vm.uiState.value.currentSegmentFill).isWithin(0.01f).of(1f / 3f)

        vm.enableProtection()
        assertThat(vm.uiState.value.protectionStage).isEqualTo(ProtectionStage.AskTimeout)
        assertThat(vm.uiState.value.currentSegmentFill).isWithin(0.01f).of(2f / 3f)

        vm.selectProtectionTimeout(1)
        vm.confirmProtectionTimeout()
        assertThat(vm.uiState.value.protectionStage).isEqualTo(ProtectionStage.AskPrivateScreen)
        assertThat(vm.uiState.value.currentSegmentFill).isWithin(0.01f).of(1f)

        vm.previousStep()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.AccountProtection)
        assertThat(vm.uiState.value.protectionStage).isEqualTo(ProtectionStage.AskTimeout)
        assertThat(vm.uiState.value.currentSegmentFill).isWithin(0.01f).of(2f / 3f)

        vm.confirmProtectionTimeout()
        vm.completeProtection(secureScreen = true)

        assertThat(vm.uiState.value.protection).isEqualTo(
            AccountProtectionDraft(lockEnabled = true, timeoutMinutes = 1, secureScreen = true),
        )
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Esse3)
        assertThat(vm.uiState.value.currentSegmentFill).isWithin(0.01f).of(1f)
    }

    @Test
    fun `connecting esse3 and receiving elearning callback auto-advance without interstitial connected card`() = runTest(dispatcher) {
        val (vm, callback) = createViewModel()
        runCurrent()

        vm.nextStep()
        vm.nextStep()
        vm.setEmail("m.rossi")
        vm.nextStep()
        vm.skipProtection()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Esse3)

        vm.setEsse3Password("secret")
        vm.connectEsse3()
        advanceUntilIdle()
        assertThat(vm.uiState.value.esse3State).isEqualTo(ServiceConnectionState.Connected)
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Elearning)

        vm.launchElearningBrowserLogin()
        val event = vm.events.first()
        assertThat(event).isInstanceOf(OnboardingEvent.OpenCustomTab::class.java)
        assertThat((event as OnboardingEvent.OpenCustomTab).url).contains("urlscheme=mybicocca")

        val token = Base64.encode("sig:::ws-tok:::priv-tok".encodeToByteArray())
        assertThat(callback.deliverCallbackUri("mybicocca://token=$token")).isTrue()
        advanceUntilIdle()

        assertThat(vm.uiState.value.elearningState).isEqualTo(ServiceConnectionState.Connected)
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Affluences)
    }

    @Test
    fun `verifying affluences and connecting mensa reaches review screen`() = runTest(dispatcher) {
        val (vm, _) = createViewModel()
        vm.nextStep()
        vm.nextStep()
        vm.setEmail("m.rossi")
        vm.nextStep()
        vm.skipProtection()
        vm.nextStep()
        vm.nextStep()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Affluences)

        vm.sendAffluencesVerification()
        advanceUntilIdle()
        assertThat(vm.uiState.value.affluencesState).isEqualTo(ServiceConnectionState.AwaitingAction)

        vm.verifyAffluencesLink()
        advanceUntilIdle()
        assertThat(vm.uiState.value.affluencesState).isEqualTo(ServiceConnectionState.Connected)
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Mensa)

        vm.setMensaPassword("secret")
        vm.connectMensa()
        advanceUntilIdle()
        assertThat(vm.uiState.value.mensaState).isEqualTo(ServiceConnectionState.Connected)
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Complete)
    }

    @Test
    fun `add account mode uses streamlined four-step flow`() = runTest(dispatcher) {
        val (vm, _) = createViewModel()
        vm.configure(OnboardingMode.AddAccount)

        assertThat(vm.uiState.value.steps).containsExactly(
            OnboardingStep.AccountSetup,
            OnboardingStep.Esse3,
            OnboardingStep.Elearning,
            OnboardingStep.OptionalServices,
        ).inOrder()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.AccountSetup)
        assertThat(vm.uiState.value.accountSetupStage).isEqualTo(AccountSetupStage.Front)
    }
}
