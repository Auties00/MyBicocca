package it.attendance100.mybicocca.ui.screen.onboarding

import com.google.common.truth.Truth.assertThat
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.core.nfc.NfcTagEmulator
import it.attendance100.mybicocca.data.auth.ElearningAuthenticator
import it.attendance100.mybicocca.data.auth.MoodleAuthCallback
import it.attendance100.mybicocca.data.local.settings.NotificationSettingsStore
import it.attendance100.mybicocca.data.local.settings.OnboardingProgress
import it.attendance100.mybicocca.data.local.settings.OnboardingProgressStore
import it.attendance100.mybicocca.data.notification.NotificationPermissions
import it.attendance100.mybicocca.domain.model.account.AcademicIdentity
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.ElearningVerificationResult
import it.attendance100.mybicocca.domain.model.account.Esse3VerificationResult
import it.attendance100.mybicocca.domain.model.account.LearningIdentity
import it.attendance100.mybicocca.domain.model.account.SignInFailure
import it.attendance100.mybicocca.domain.model.account.SignInResult
import it.attendance100.mybicocca.domain.model.account.VerifiedElearningSession
import it.attendance100.mybicocca.domain.model.account.VerifiedEsse3Session
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.library.LibraryPendingValidation
import it.attendance100.mybicocca.domain.model.mensa.MensaSession
import it.attendance100.mybicocca.domain.repository.LibraryNoReservationsException
import it.attendance100.mybicocca.domain.repository.MensaInvalidCredentialsException
import it.attendance100.mybicocca.domain.repository.MensaRepository
import it.attendance100.mybicocca.domain.usecase.account.CompleteSignInUseCase
import it.attendance100.mybicocca.domain.usecase.account.VerifyElearningSignInUseCase
import it.attendance100.mybicocca.domain.usecase.account.VerifyEsse3SignInUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.GetCourseCatalogUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.GetCourseElearningSpacesUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.ReleaseStagedCourseSessionUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.SaveCourseSelectionUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.SubscribeToElearningSpaceUseCase
import it.attendance100.mybicocca.domain.usecase.library.ConfirmLibraryEmailValidationUseCase
import it.attendance100.mybicocca.domain.usecase.library.GetLibraryPendingStateUseCase
import it.attendance100.mybicocca.domain.repository.LibraryRepository
import it.attendance100.mybicocca.domain.model.account.ServiceSlot
import it.attendance100.mybicocca.domain.usecase.library.RequestLibraryEmailValidationUseCase
import it.attendance100.mybicocca.domain.usecase.security.SetAppLockEnabledUseCase
import it.attendance100.mybicocca.domain.usecase.security.SetLockTimeoutUseCase
import it.attendance100.mybicocca.domain.usecase.security.SetSecureScreenUseCase
import it.attendance100.mybicocca.domain.usecase.security.UnlockAppUseCase
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.LibraryLoginFeedback
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.LibraryLoginPhase
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test
import java.io.IOException
import java.time.Instant
import kotlin.io.encoding.Base64
import it.attendance100.mybicocca.domain.repository.CoffeecAppRepository
import it.attendance100.mybicocca.domain.repository.CoffeecAppInvalidCredentialsException
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSession
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppWallet
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppLoginError

@OptIn(ExperimentalCoroutinesApi::class)
class OnboardingViewModelTest {

    private val dispatcher = StandardTestDispatcher()

    private val academic = AcademicIdentity(
        recordUserId = "rec-1",
        personId = 10L,
        fiscalCode = null,
        careers = emptyList(),
    )

    private val learning = LearningIdentity(
        lmsUserId = 42,
        lmsUsername = "m.rossi@campus.unimib.it",
        locale = "it",
        isSiteAdmin = false,
        maxUploadFileSizeBytes = 0L,
        storageQuotaBytes = 0L,
    )

    private val sampleAccount = Account(
        id = AccountId("acc-1"),
        username = "m.rossi@campus.unimib.it",
        displayName = "Mario Rossi",
        academic = academic,
        learning = learning,
        createdAt = Instant.EPOCH,
        lastUsedAt = Instant.EPOCH,
        lastSyncedAt = Instant.EPOCH,
    )

    private val verifiedEsse3 = VerifiedEsse3Session(
        username = "m.rossi@campus.unimib.it",
        password = "secret",
        displayName = "Mario Rossi",
        academic = academic,
        jwt = "jwt-1",
    )

    private val verifiedElearning = VerifiedElearningSession(
        wsToken = "ws-tok",
        privateToken = "priv-tok",
        learning = learning,
    )

    private lateinit var verifyEsse3SignIn: VerifyEsse3SignInUseCase
    private lateinit var verifyElearningSignIn: VerifyElearningSignInUseCase
    private lateinit var completeSignIn: CompleteSignInUseCase
    private lateinit var requestLibraryEmailValidation: RequestLibraryEmailValidationUseCase
    private lateinit var confirmLibraryEmailValidation: ConfirmLibraryEmailValidationUseCase
    private lateinit var getLibraryPendingState: GetLibraryPendingStateUseCase
    private lateinit var mensaRepository: MensaRepository
    private lateinit var coffeecAppRepository: CoffeecAppRepository
    private lateinit var setAppLockEnabled: SetAppLockEnabledUseCase
    private lateinit var setLockTimeoutMinutes: SetLockTimeoutUseCase
    private lateinit var setSecureScreenEnabled: SetSecureScreenUseCase
    private lateinit var unlockApp: UnlockAppUseCase
    private lateinit var notificationPermissions: NotificationPermissions
    private lateinit var notificationSettings: NotificationSettingsStore
    private lateinit var onboardingProgress: OnboardingProgressStore
    private lateinit var nfcTagEmulator: NfcTagEmulator
    private val libraryRepository: LibraryRepository = mockk(relaxed = true)
    private val getCourseCatalog: GetCourseCatalogUseCase = mockk()
    private val getCourseElearningSpaces: GetCourseElearningSpacesUseCase = mockk()
    private val subscribeToElearningSpace: SubscribeToElearningSpaceUseCase = mockk()
    private val saveCourseSelection: SaveCourseSelectionUseCase = mockk(relaxed = true)
    private val releaseStagedCourseSession: ReleaseStagedCourseSessionUseCase = mockk(relaxed = true)

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
        verifyEsse3SignIn = mockk()
        verifyElearningSignIn = mockk()
        completeSignIn = mockk()
        requestLibraryEmailValidation = mockk()
        confirmLibraryEmailValidation = mockk()
        getLibraryPendingState = mockk {
            coEvery { pendingValidation(any()) } returns null
        }
        mensaRepository = mockk()
        every { mensaRepository.consumePendingPasswordReset(any()) } returns false
        coEvery { mensaRepository.adoptStagedSignIn(any()) } returns Unit
        coEvery { mensaRepository.discardStagedSignIn() } returns Unit
        coffeecAppRepository = mockk()
        coEvery { coffeecAppRepository.adoptStagedSignIn(any()) } returns Unit
        coEvery { coffeecAppRepository.discardStagedSignIn() } returns Unit
        setAppLockEnabled = mockk(relaxed = true)
        setLockTimeoutMinutes = mockk(relaxed = true)
        setSecureScreenEnabled = mockk(relaxed = true)
        unlockApp = mockk(relaxed = true)
        notificationPermissions = mockk { every { needsPermissionRequest() } returns true }
        notificationSettings = mockk(relaxed = true)
        nfcTagEmulator = mockk {
            every { isNfcAvailable() } returns true
            every { isNfcEnabled() } returns true
            every { isSupported() } returns true
        }
        onboardingProgress = mockk(relaxed = true) {
            every { progress } returns flowOf(null)
        }

        coEvery { verifyEsse3SignIn("m.rossi@campus.unimib.it", "secret") } returns
            Esse3VerificationResult.Success(verifiedEsse3)
        coEvery { verifyElearningSignIn("ws-tok", "priv-tok") } returns
            ElearningVerificationResult.Success(verifiedElearning)
        coEvery { completeSignIn(verifiedEsse3, verifiedElearning) } returns
            SignInResult.Success(sampleAccount)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun createViewModel(
        callback: MoodleAuthCallback = MoodleAuthCallback(ElearningAuthenticator()),
    ): Pair<OnboardingViewModel, MoodleAuthCallback> {
        val authenticator = ElearningAuthenticator()
        val vm = OnboardingViewModel(
            elearningAuthenticator = authenticator,
            moodleAuthCallback = callback,
            verifyEsse3SignIn = verifyEsse3SignIn,
            verifyElearningSignIn = verifyElearningSignIn,
            completeSignIn = completeSignIn,
            requestLibraryEmailValidation = requestLibraryEmailValidation,
            confirmLibraryEmailValidation = confirmLibraryEmailValidation,
            getLibraryPendingState = getLibraryPendingState,
            libraryRepository = libraryRepository,
            mensaRepository = mensaRepository,
            coffeecAppRepository = coffeecAppRepository,
            setAppLockEnabled = setAppLockEnabled,
            setLockTimeoutMinutes = setLockTimeoutMinutes,
            setSecureScreenEnabled = setSecureScreenEnabled,
            unlockApp = unlockApp,
            notificationPermissions = notificationPermissions,
            notificationSettings = notificationSettings,
            onboardingProgress = onboardingProgress,
            nfcTagEmulator = nfcTagEmulator,
            getCourseCatalog = getCourseCatalog,
            getCourseElearningSpaces = getCourseElearningSpaces,
            subscribeToElearningSpace = subscribeToElearningSpace,
            saveCourseSelection = saveCourseSelection,
            releaseStagedCourseSession = releaseStagedCourseSession,
            programmeOffers = mockk(relaxed = true),
            manageExternalCalendars = mockk(relaxed = true),
            calendarSettings = mockk(relaxed = true),
        )
        return vm to callback
    }

    /** Advances from Welcome through Language and both Theme sub-pages to Esse3. */
    private fun OnboardingViewModel.reachEsse3() {
        while (uiState.value.currentStep != OnboardingStep.Esse3) nextStep()
    }

    /** Confirms the career and the courses, when the flow is on those steps: these tests are about the rest. */
    private fun OnboardingViewModel.passCareerAndCourses() {
        if (uiState.value.currentStep == OnboardingStep.Career) {
            nextStep()
            nextStep()
        }
    }

    /** Leaves the e-learning step, the list of its courses and the shared calendars step that follows it. */
    private fun OnboardingViewModel.leaveElearning() {
        nextStep()
        if (uiState.value.currentStep == OnboardingStep.ElearningCourses) nextStep()
        if (uiState.value.currentStep == OnboardingStep.SharedCalendars) nextStep()
    }

    private fun encodedMoodleToken(ws: String = "ws-tok", priv: String = "priv-tok"): String =
        Base64.encode("sig:::$ws:::$priv".encodeToByteArray())

    @Test
    fun `first launch flow follows welcome, language, theme, esse3, career, courses, elearning, its courses, shared calendars, mensa, affluences, coffeecapp, protection, complete order`() = runTest(dispatcher) {
        val (vm, _) = createViewModel()
        // The tag emulation setup only joins once CoffeecApp is signed in.
        assertThat(vm.uiState.value.steps).containsExactly(
            OnboardingStep.Welcome,
            OnboardingStep.Language,
            OnboardingStep.Theme,
            OnboardingStep.Esse3,
            OnboardingStep.Career,
            OnboardingStep.Courses,
            OnboardingStep.Elearning,
            OnboardingStep.ElearningCourses,
            OnboardingStep.SharedCalendars,
            OnboardingStep.Mensa,
            OnboardingStep.Affluences,
            OnboardingStep.CoffeecApp,
            OnboardingStep.AccountProtection,
            OnboardingStep.Notifications,
            OnboardingStep.Complete,
        ).inOrder()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Welcome)
        assertThat(vm.uiState.value.trackedStepTotal).isEqualTo(14)
    }

    @Test
    fun `notifications step is left out where the permission is not needed`() = runTest(dispatcher) {
        every { notificationPermissions.needsPermissionRequest() } returns false
        val (vm, _) = createViewModel()
        assertThat(vm.uiState.value.steps).doesNotContain(OnboardingStep.Notifications)
    }

    @Test
    fun `theme step splits into palette and brightness sub-pages with back navigation`() = runTest(dispatcher) {
        val (vm, _) = createViewModel()
        runCurrent()

        vm.nextStep() // Language
        vm.nextStep() // Theme -> Palette
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Theme)
        assertThat(vm.uiState.value.themeStage).isEqualTo(ThemeStage.Palette)
        assertThat(vm.uiState.value.currentSegmentFill).isWithin(0.01f).of(0.5f)

        vm.nextStep() // Theme -> Brightness
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Theme)
        assertThat(vm.uiState.value.themeStage).isEqualTo(ThemeStage.Brightness)
        assertThat(vm.uiState.value.currentSegmentFill).isWithin(0.01f).of(1f)

        vm.nextStep() // Esse3
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Esse3)

        vm.previousStep() // Back into Theme lands on Brightness
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Theme)
        assertThat(vm.uiState.value.themeStage).isEqualTo(ThemeStage.Brightness)

        vm.previousStep() // Back within Theme goes to Palette
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Theme)
        assertThat(vm.uiState.value.themeStage).isEqualTo(ThemeStage.Palette)

        vm.previousStep() // Back from Palette returns to Language
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Language)
    }

    @Test
    fun `answering the notifications step records the ask and advances`() = runTest(dispatcher) {
        val (vm, _) = createViewModel()
        vm.configure(OnboardingMode.FirstLaunch)
        while (vm.uiState.value.currentStep != OnboardingStep.Notifications) vm.nextStep()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Notifications)

        vm.finishNotificationsStep()
        advanceUntilIdle()

        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Complete)
        coVerify(exactly = 1) { notificationSettings.setPermissionAsked() }
    }

    @Test
    fun `esse3 rejects invalid email, surfaces backend bad credentials, and advances on verified login`() = runTest(dispatcher) {
        coEvery { verifyEsse3SignIn("m.rossi@campus.unimib.it", "wrong") } returns
            Esse3VerificationResult.Failure(SignInFailure.BadCredentials)

        val (vm, callback) = createViewModel()
        runCurrent()

        vm.reachEsse3()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Esse3)

        vm.setEmail("mario@invalid")
        vm.setEsse3Password("wrong")
        vm.connectEsse3()
        advanceUntilIdle()
        vm.passCareerAndCourses()
        assertThat(vm.uiState.value.emailError).isTrue()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Esse3)
        coVerify(exactly = 0) { verifyEsse3SignIn(any(), any()) }

        vm.setEmail("m.rossi")
        vm.connectEsse3()
        advanceUntilIdle()
        vm.passCareerAndCourses()
        assertThat(vm.uiState.value.esse3Error).isEqualTo(SignInFailure.BadCredentials)
        assertThat(vm.uiState.value.esse3CredentialsRejected).isTrue()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Esse3)

        // Typed one character at a time, so the sheet offers to save the password.
        vm.setEsse3Password("")
        "secret".indices.forEach { vm.setEsse3Password("secret".substring(0, it + 1)) }
        assertThat(vm.uiState.value.esse3Error).isNull()
        assertThat(vm.uiState.value.esse3CredentialsRejected).isFalse()

        vm.connectEsse3()
        advanceUntilIdle()
        vm.passCareerAndCourses()
        // Holds on Esse3 with the password intact until the save-password prompt is over.
        assertThat(vm.uiState.value.esse3State).isEqualTo(ServiceConnectionState.Connected)
        assertThat(vm.uiState.value.esse3AwaitingSave).isTrue()
        assertThat(vm.uiState.value.esse3Password).isEqualTo("secret")
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Esse3)

        vm.finishEsse3SignIn()
        vm.passCareerAndCourses()
        assertThat(vm.uiState.value.esse3AwaitingSave).isFalse()
        assertThat(vm.uiState.value.esse3Password).isEmpty()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Elearning)

        vm.launchElearningBrowserLogin()
        val tabEvent = vm.events.first()
        assertThat(tabEvent).isInstanceOf(OnboardingEvent.OpenCustomTab::class.java)
        assertThat((tabEvent as OnboardingEvent.OpenCustomTab).url).contains("urlscheme=mybicocca")
        assertThat(tabEvent.private).isFalse()

        assertThat(callback.deliverCallbackUri("mybicocca://token=${encodedMoodleToken()}")).isTrue()
        advanceUntilIdle()

        // Stays on the step to show which account signed in.
        assertThat(vm.uiState.value.elearningState).isEqualTo(ServiceConnectionState.Connected)
        assertThat(vm.uiState.value.elearningUsername).isEqualTo(learning.lmsUsername)
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Elearning)
        coVerify(exactly = 1) { verifyElearningSignIn("ws-tok", "priv-tok") }

        vm.leaveElearning()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Mensa)
    }

    @Test
    fun `the moodle callback reaches the flow that opened the browser, not an idle one`() = runTest(dispatcher) {
        val callback = MoodleAuthCallback(ElearningAuthenticator())
        // The first-launch ViewModel outlives sign-in and keeps listening.
        val (idle, _) = createViewModel(callback)
        val (adding, _) = createViewModel(callback)
        runCurrent()
        adding.configure(OnboardingMode.AddAccount)
        adding.nextStep()
        adding.setEmail("m.rossi")
        adding.setEsse3Password("secret")
        adding.connectEsse3()
        advanceUntilIdle()
        adding.finishEsse3SignIn()
        adding.passCareerAndCourses()
        assertThat(adding.uiState.value.currentStep).isEqualTo(OnboardingStep.Elearning)
        adding.launchElearningBrowserLogin()
        adding.events.first()

        callback.deliverCallbackUri("mybicocca://token=${encodedMoodleToken()}")
        advanceUntilIdle()

        assertThat(adding.uiState.value.elearningState).isEqualTo(ServiceConnectionState.Connected)
        assertThat(idle.uiState.value.elearningState).isEqualTo(ServiceConnectionState.Idle)
    }

    @Test
    fun `changing the elearning account forgets it and signs in again in a private tab`() = runTest(dispatcher) {
        val (vm, callback) = createViewModel()
        runCurrent()
        vm.reachEsse3()
        vm.setEmail("m.rossi")
        vm.setEsse3Password("secret")
        vm.connectEsse3()
        advanceUntilIdle()
        vm.passCareerAndCourses()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Elearning)
        vm.launchElearningBrowserLogin()
        vm.events.first()
        callback.deliverCallbackUri("mybicocca://token=${encodedMoodleToken()}")
        advanceUntilIdle()
        assertThat(vm.uiState.value.elearningUsername).isNotNull()

        vm.changeElearningAccount()

        val tabEvent = vm.events.first() as OnboardingEvent.OpenCustomTab
        assertThat(tabEvent.private).isTrue()
        assertThat(vm.uiState.value.elearningUsername).isNull()
        assertThat(vm.uiState.value.elearningState).isEqualTo(ServiceConnectionState.AwaitingAction)
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Elearning)
    }

    @Test
    fun `elearning verification failure resets state and emits error event`() = runTest(dispatcher) {
        coEvery { verifyElearningSignIn("bad-ws", "priv-tok") } returns
            ElearningVerificationResult.Failure(SignInFailure.NoConnection)

        val (vm, callback) = createViewModel()
        runCurrent()

        vm.reachEsse3()
        vm.setEmail("m.rossi")
        vm.setEsse3Password("secret")
        vm.connectEsse3()
        advanceUntilIdle()
        vm.finishEsse3SignIn()
        vm.passCareerAndCourses()

        vm.launchElearningBrowserLogin()
        vm.events.first() // OpenCustomTab

        callback.deliverCallbackUri("mybicocca://token=${encodedMoodleToken(ws = "bad-ws")}")
        advanceUntilIdle()

        assertThat(vm.uiState.value.elearningState).isEqualTo(ServiceConnectionState.Idle)
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Elearning)
        assertThat(vm.uiState.value.error).isEqualTo(OnboardingError.ElearningFailed(SignInFailure.NoConnection))
    }

    @Test
    fun `an elearning account other than the esse3 one is refused and signing in again opens a private tab`() = runTest(dispatcher) {
        coEvery { verifyElearningSignIn("other-ws", "priv-tok") } returns ElearningVerificationResult.Success(
            VerifiedElearningSession(
                wsToken = "other-ws",
                privateToken = "priv-tok",
                learning = learning.copy(lmsUsername = "l.bianchi@campus.unimib.it"),
            ),
        )
        val (vm, callback) = createViewModel()
        runCurrent()
        vm.reachEsse3()
        vm.setEmail("m.rossi")
        vm.setEsse3Password("secret")
        vm.connectEsse3()
        advanceUntilIdle()
        vm.finishEsse3SignIn()
        vm.passCareerAndCourses()
        vm.launchElearningBrowserLogin()
        vm.events.first()

        callback.deliverCallbackUri("mybicocca://token=${encodedMoodleToken(ws = "other-ws")}")
        advanceUntilIdle()

        assertThat(vm.uiState.value.error).isEqualTo(
            OnboardingError.ElearningAccountMismatch("m.rossi@campus.unimib.it", "l.bianchi@campus.unimib.it"),
        )
        assertThat(vm.uiState.value.elearningState).isEqualTo(ServiceConnectionState.Idle)
        assertThat(vm.uiState.value.elearningUsername).isNull()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Elearning)

        vm.retryError()

        val tabEvent = vm.events.first() as OnboardingEvent.OpenCustomTab
        assertThat(tabEvent.private).isTrue()
        assertThat(vm.uiState.value.error).isNull()
        assertThat(vm.uiState.value.elearningState).isEqualTo(ServiceConnectionState.AwaitingAction)
    }

    @Test
    fun `accounts match on the part before the at sign, ignoring case and domain`() {
        assertThat(OnboardingUiState.isSameAccount("m.rossi", "M.Rossi@campus.unimib.it")).isTrue()
        assertThat(OnboardingUiState.isSameAccount("m.rossi@campus.unimib.it", "m.rossi@unimib.it")).isTrue()
        assertThat(OnboardingUiState.isSameAccount("m.rossi@campus.unimib.it", "l.bianchi@campus.unimib.it")).isFalse()
        assertThat(OnboardingUiState.isSameAccount("", "")).isFalse()
    }

    @Test
    fun `affluences sends validation, handles link not opened, verifies silently on resume, and advances on dismiss`() = runTest(dispatcher) {
        coEvery { requestLibraryEmailValidation("m.rossi@campus.unimib.it", ServiceSlot.Staged) } returns "req-123"
        coEvery { confirmLibraryEmailValidation("m.rossi@campus.unimib.it", "req-123", ServiceSlot.Staged) } returnsMany listOf(false, true)

        val (vm, callback) = createViewModel()
        runCurrent()

        vm.reachEsse3()
        vm.setEmail("m.rossi")
        vm.setEsse3Password("secret")
        vm.connectEsse3()
        advanceUntilIdle()
        vm.finishEsse3SignIn()
        vm.passCareerAndCourses()

        vm.launchElearningBrowserLogin()
        vm.events.first()
        callback.deliverCallbackUri("mybicocca://token=${encodedMoodleToken()}")
        advanceUntilIdle()
        vm.leaveElearning()
        vm.skipMensa()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Affluences)

        vm.sendAffluencesVerification()
        advanceUntilIdle()
        assertThat(vm.uiState.value.affluencesState).isEqualTo(ServiceConnectionState.AwaitingAction)
        assertThat(vm.uiState.value.affluencesPhase).isEqualTo(LibraryLoginPhase.AwaitingClick)

        vm.verifyAffluencesLink()
        advanceUntilIdle()
        assertThat(vm.uiState.value.affluencesFeedback).isEqualTo(LibraryLoginFeedback.LinkNotOpened)
        vm.dismissAffluencesFeedback()
        assertThat(vm.uiState.value.affluencesFeedback).isNull()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Affluences)

        vm.checkAffluencesSilently()
        advanceUntilIdle()
        assertThat(vm.uiState.value.affluencesState).isEqualTo(ServiceConnectionState.Connected)
        assertThat(vm.uiState.value.affluencesFeedback).isEqualTo(LibraryLoginFeedback.LoggedIn)

        vm.dismissAffluencesFeedback()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.CoffeecApp)
    }

    @Test
    fun `prepareAffluencesModal restores pending validation for matching email`() = runTest(dispatcher) {
        coEvery { getLibraryPendingState.pendingValidation(any()) } returns LibraryPendingValidation(
            email = "m.rossi@campus.unimib.it",
            requestUuid = "pending-uuid",
            createdAt = Instant.EPOCH,
        )

        val (vm, _) = createViewModel()
        vm.setEmail("m.rossi")
        vm.prepareAffluencesModal()
        advanceUntilIdle()

        assertThat(vm.uiState.value.affluencesState).isEqualTo(ServiceConnectionState.AwaitingAction)
        assertThat(vm.uiState.value.affluencesPhase).isEqualTo(LibraryLoginPhase.AwaitingClick)
    }

    @Test
    fun `mensa login handles invalid credentials and succeeds with normalized email`() = runTest(dispatcher) {
        val badCreds = MensaInvalidCredentialsException()
        coEvery { mensaRepository.login("m.rossi@campus.unimib.it", "wrong", ServiceSlot.Staged) } throws badCreds
        coEvery { mensaRepository.login("m.rossi@campus.unimib.it", "goodpass", ServiceSlot.Staged) } returns MensaSession(
            email = "m.rossi@campus.unimib.it",
            userName = "Mario Rossi",
            barcode = "U-1",
            walletBalance = null,
        )

        val (vm, callback) = createViewModel()
        runCurrent()

        vm.reachEsse3()
        vm.setEmail("m.rossi")
        vm.setEsse3Password("secret")
        vm.connectEsse3()
        advanceUntilIdle()
        vm.finishEsse3SignIn()
        vm.passCareerAndCourses()

        vm.launchElearningBrowserLogin()
        vm.events.first()
        callback.deliverCallbackUri("mybicocca://token=${encodedMoodleToken()}")
        advanceUntilIdle()
        vm.leaveElearning()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Mensa)

        vm.connectMensa("m.rossi", "wrong")
        advanceUntilIdle()
        assertThat(vm.uiState.value.mensaState).isEqualTo(ServiceConnectionState.Idle)
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Mensa)
        assertThat(vm.uiState.value.error).isEqualTo(OnboardingError.MensaLoginFailed(badCreds))
        vm.dismissError()

        vm.connectMensa("m.rossi", "goodpass")
        advanceUntilIdle()
        assertThat(vm.uiState.value.mensaState).isEqualTo(ServiceConnectionState.Connected)
        assertThat(vm.uiState.value.mensaAwaitingSave).isTrue()
        assertThat(vm.uiState.value.mensaPassword).isEqualTo("goodpass")
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Mensa)

        vm.finishMensaSignIn()
        assertThat(vm.uiState.value.mensaAwaitingSave).isFalse()
        assertThat(vm.uiState.value.mensaPassword).isEmpty()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Affluences)
    }

    @Test
    fun `mensa sign-in with filled credentials skips the save offer`() = runTest(dispatcher) {
        coEvery { mensaRepository.login("m.rossi@campus.unimib.it", "goodpass", ServiceSlot.Staged) } returns MensaSession(
            email = "m.rossi@campus.unimib.it",
            userName = "Mario Rossi",
            barcode = "U-1",
            walletBalance = null,
        )
        val (vm, callback) = createViewModel()
        runCurrent()
        vm.reachEsse3()
        vm.setEmail("m.rossi")
        vm.setEsse3Password("secret")
        vm.connectEsse3()
        advanceUntilIdle()
        vm.passCareerAndCourses()
        vm.launchElearningBrowserLogin()
        vm.events.first()
        callback.deliverCallbackUri("mybicocca://token=${encodedMoodleToken()}")
        advanceUntilIdle()
        vm.leaveElearning()

        vm.connectMensa("m.rossi", "goodpass", offerSave = false)
        advanceUntilIdle()

        assertThat(vm.uiState.value.mensaAwaitingSave).isFalse()
        assertThat(vm.uiState.value.mensaPassword).isEmpty()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Affluences)
    }

    @Test
    fun `first launch finish persists protection settings, disarms app lock, and commits account`() = runTest(dispatcher) {
        coEvery { completeSignIn(verifiedEsse3, verifiedElearning) } returns
            SignInResult.Success(sampleAccount)

        val (vm, callback) = createViewModel()
        runCurrent()

        vm.reachEsse3()
        vm.setEmail("m.rossi")
        vm.setEsse3Password("secret")
        vm.connectEsse3()
        advanceUntilIdle()
        vm.finishEsse3SignIn()
        vm.passCareerAndCourses()

        vm.launchElearningBrowserLogin()
        vm.events.first()
        callback.deliverCallbackUri("mybicocca://token=${encodedMoodleToken()}")
        advanceUntilIdle()
        vm.leaveElearning()

        vm.skipMensa()
        vm.skipAffluences()
        vm.skipCoffeecApp()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.AccountProtection)

        vm.enableProtection()
        vm.selectProtectionTimeout(1)
        vm.confirmProtectionTimeout()
        vm.completeProtection(secureScreen = true)
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Notifications)
        vm.finishNotificationsStep()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Complete)

        // Calling configure with the same mode mid-flow must not reset progress.
        vm.configure(OnboardingMode.FirstLaunch)
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Complete)

        vm.finishOnboarding()
        advanceUntilIdle()

        coVerify(exactly = 1) { setLockTimeoutMinutes(1) }
        coVerify(exactly = 1) { setSecureScreenEnabled(true) }
        coVerify(exactly = 1) { setAppLockEnabled(true) }
        coVerify(exactly = 1) { unlockApp() }
        coVerify(exactly = 1) { completeSignIn(verifiedEsse3, verifiedElearning) }

        assertThat(vm.events.first()).isEqualTo(
            OnboardingEvent.Completed(sampleAccount),
        )
        assertThat(vm.uiState.value.completed).isTrue()

        // Re-entering FirstLaunch after completion starts fresh at Welcome.
        vm.configure(OnboardingMode.FirstLaunch)
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Welcome)
        assertThat(vm.uiState.value.completed).isFalse()
    }

    @Test
    fun `add account mode commits account without overwriting device protection settings`() = runTest(dispatcher) {
        val (vm, callback) = createViewModel()
        runCurrent()
        vm.configure(OnboardingMode.AddAccount)

        assertThat(vm.uiState.value.steps).containsExactly(
            OnboardingStep.Welcome,
            OnboardingStep.Esse3,
            OnboardingStep.Career,
            OnboardingStep.Courses,
            OnboardingStep.Elearning,
            OnboardingStep.ElearningCourses,
            OnboardingStep.SharedCalendars,
            OnboardingStep.Mensa,
            OnboardingStep.Affluences,
            OnboardingStep.CoffeecApp,
            OnboardingStep.Complete,
        ).inOrder()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Welcome)
        vm.nextStep()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Esse3)

        vm.setEmail("m.rossi")
        vm.setEsse3Password("secret")
        vm.connectEsse3()
        advanceUntilIdle()
        vm.finishEsse3SignIn()
        vm.passCareerAndCourses()

        vm.launchElearningBrowserLogin()
        vm.events.first()
        callback.deliverCallbackUri("mybicocca://token=${encodedMoodleToken()}")
        advanceUntilIdle()
        vm.leaveElearning()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Mensa)
        vm.skipMensa()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Affluences)

        vm.skipAffluences()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.CoffeecApp)
        vm.skipCoffeecApp()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Complete)
        coVerify(exactly = 0) { completeSignIn(any(), any()) }

        // "Entra" on the Complete page saves the account.
        vm.finishOnboarding()
        advanceUntilIdle()

        coVerify(exactly = 0) { setAppLockEnabled(any()) }
        coVerify(exactly = 0) { setLockTimeoutMinutes(any()) }
        coVerify(exactly = 0) { setSecureScreenEnabled(any()) }
        coVerify(exactly = 0) { unlockApp() }
        coVerify(exactly = 1) { completeSignIn(verifiedEsse3, verifiedElearning) }
        // Sign-ins made during setup become the new account's own.
        coVerify(exactly = 1) { libraryRepository.adoptStagedSignIn(sampleAccount.id) }
        coVerify(exactly = 1) { mensaRepository.adoptStagedSignIn(sampleAccount.id) }
        coVerify(exactly = 1) { coffeecAppRepository.adoptStagedSignIn(sampleAccount.id) }

        assertThat(vm.events.first()).isEqualTo(
            OnboardingEvent.Completed(sampleAccount),
        )
    }

    @Test
    fun `affluences send failure preserves idle state and reports error`() = runTest(dispatcher) {
        val ioError = IOException("no internet")
        coEvery { requestLibraryEmailValidation("m.rossi@campus.unimib.it", ServiceSlot.Staged) } throws ioError

        val (vm, _) = createViewModel()
        vm.setEmail("m.rossi")
        vm.sendAffluencesVerification()
        advanceUntilIdle()

        assertThat(vm.uiState.value.affluencesState).isEqualTo(ServiceConnectionState.Idle)
        assertThat(vm.uiState.value.affluencesPhase).isEqualTo(LibraryLoginPhase.EnterEmail)
        assertThat(vm.uiState.value.error).isEqualTo(OnboardingError.AffluencesSendFailed(ioError))
    }

    @Test
    fun `a password the manager filled in skips the save offer and advances`() = runTest(dispatcher) {
        val (vm, _) = createViewModel()
        runCurrent()
        vm.reachEsse3()
        vm.setEmail("m.rossi@campus.unimib.it")
        vm.setEsse3Password("secret")
        vm.connectEsse3()
        advanceUntilIdle()
        vm.passCareerAndCourses()

        assertThat(vm.uiState.value.esse3AwaitingSave).isFalse()
        assertThat(vm.uiState.value.esse3Password).isEmpty()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Elearning)
    }

    @Test
    fun `editing a filled password brings the save offer back`() = runTest(dispatcher) {
        val (vm, _) = createViewModel()
        runCurrent()
        vm.reachEsse3()
        vm.setEmail("m.rossi")
        vm.setEsse3Password("secreX")
        vm.setEsse3Password("secre")
        vm.setEsse3Password("secret")
        vm.connectEsse3()
        advanceUntilIdle()
        vm.passCareerAndCourses()

        assertThat(vm.uiState.value.esse3AwaitingSave).isTrue()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Esse3)
    }

    @Test
    fun `retyping exactly the filled password skips the save offer`() = runTest(dispatcher) {
        val (vm, _) = createViewModel()
        runCurrent()
        vm.reachEsse3()
        vm.setEmail("m.rossi@campus.unimib.it")
        vm.setEsse3Password("secret")
        vm.setEsse3Password("secre")
        vm.setEsse3Password("secret")
        vm.connectEsse3()
        advanceUntilIdle()
        vm.passCareerAndCourses()

        assertThat(vm.uiState.value.esse3AwaitingSave).isFalse()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Elearning)
    }

    @Test
    fun `a filled password with a different email still offers to save`() = runTest(dispatcher) {
        coEvery { verifyEsse3SignIn("l.bianchi@campus.unimib.it", "secret") } returns
            Esse3VerificationResult.Success(verifiedEsse3)
        val (vm, _) = createViewModel()
        runCurrent()
        vm.reachEsse3()
        vm.setEmail("m.rossi@campus.unimib.it")
        vm.setEsse3Password("secret")
        vm.setEmail("")
        "l.bianchi".indices.forEach { vm.setEmail("l.bianchi".substring(0, it + 1)) }
        vm.connectEsse3()
        advanceUntilIdle()
        vm.passCareerAndCourses()

        assertThat(vm.uiState.value.esse3AwaitingSave).isTrue()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Esse3)
    }

    @Test
    fun `affluences no reservations shows friendly first-time state and supports alternate email`() = runTest(dispatcher) {
        coEvery { requestLibraryEmailValidation("m.rossi@campus.unimib.it", ServiceSlot.Staged) } throws
            LibraryNoReservationsException("m.rossi@campus.unimib.it")
        coEvery { requestLibraryEmailValidation("mario.personal@example.com", ServiceSlot.Staged) } returns "req-personal"
        coEvery { confirmLibraryEmailValidation("mario.personal@example.com", "req-personal", ServiceSlot.Staged) } returns true

        val (vm, callback) = createViewModel()
        runCurrent()

        vm.reachEsse3()
        vm.setEmail("m.rossi")
        vm.setEsse3Password("secret")
        vm.connectEsse3()
        advanceUntilIdle()
        vm.finishEsse3SignIn()
        vm.passCareerAndCourses()
        vm.launchElearningBrowserLogin()
        vm.events.first()
        callback.deliverCallbackUri("mybicocca://token=${encodedMoodleToken()}")
        advanceUntilIdle()
        vm.leaveElearning()
        vm.skipMensa()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Affluences)

        vm.sendAffluencesVerification()
        advanceUntilIdle()
        assertThat(vm.uiState.value.error).isNull()
        assertThat(vm.uiState.value.affluencesNoBookingsEmail).isEqualTo("m.rossi@campus.unimib.it")
        assertThat(vm.uiState.value.affluencesState).isEqualTo(ServiceConnectionState.Idle)

        vm.useAnotherAffluencesEmail()
        assertThat(vm.uiState.value.affluencesNoBookingsEmail).isNull()
        assertThat(vm.uiState.value.affluencesEditingEmail).isTrue()

        vm.setAffluencesEmail("mario.personal@example.com")
        vm.sendAffluencesVerification()
        advanceUntilIdle()
        assertThat(vm.uiState.value.affluencesPhase).isEqualTo(LibraryLoginPhase.AwaitingClick)

        vm.verifyAffluencesLink()
        advanceUntilIdle()
        assertThat(vm.uiState.value.affluencesState).isEqualTo(ServiceConnectionState.Connected)
        assertThat(vm.uiState.value.affluencesFeedback).isEqualTo(LibraryLoginFeedback.LoggedIn)
    }

    @Test
    fun `signing in with a reset's temporary password offers to replace it`() = runTest(dispatcher) {
        coEvery { mensaRepository.changePassword("TempPw1!", "MyNewPw1!", ServiceSlot.Staged) } returns Unit
        val (vm, callback) = createViewModel()
        signInToMensaAfterReset(vm, callback)

        assertThat(vm.uiState.value.mensaTemporaryPassword).isTrue()
        assertThat(vm.uiState.value.mensaAwaitingSave).isFalse()

        vm.changeMensaPassword("MyNewPw1!")
        advanceUntilIdle()

        coVerify(exactly = 1) { mensaRepository.changePassword("TempPw1!", "MyNewPw1!", ServiceSlot.Staged) }
        assertThat(vm.uiState.value.mensaTemporaryPassword).isFalse()
        assertThat(vm.uiState.value.mensaPassword).isEqualTo("MyNewPw1!")
        assertThat(vm.uiState.value.mensaAwaitingSave).isTrue()
    }

    @Test
    fun `keeping the temporary password offers to save it`() = runTest(dispatcher) {
        val (vm, callback) = createViewModel()
        signInToMensaAfterReset(vm, callback)

        vm.keepTemporaryMensaPassword()

        assertThat(vm.uiState.value.mensaTemporaryPassword).isFalse()
        assertThat(vm.uiState.value.mensaPassword).isEqualTo("TempPw1!")
        assertThat(vm.uiState.value.mensaAwaitingSave).isTrue()
        coVerify(exactly = 0) { mensaRepository.changePassword(any(), any(), any()) }
    }

    private fun kotlinx.coroutines.test.TestScope.signInToMensaAfterReset(vm: OnboardingViewModel, callback: MoodleAuthCallback) {
        coEvery { mensaRepository.login("m.rossi@campus.unimib.it", "TempPw1!", ServiceSlot.Staged) } returns MensaSession(
            email = "m.rossi@campus.unimib.it",
            userName = "Mario Rossi",
            barcode = "U-1",
            walletBalance = null,
        )
        every { mensaRepository.consumePendingPasswordReset("m.rossi@campus.unimib.it") } returns true
        runCurrent()
        vm.reachEsse3()
        vm.setEmail("m.rossi")
        vm.setEsse3Password("secret")
        vm.connectEsse3()
        advanceUntilIdle()
        vm.passCareerAndCourses()
        vm.launchElearningBrowserLogin()
        callback.deliverCallbackUri("mybicocca://token=${encodedMoodleToken()}")
        advanceUntilIdle()
        vm.leaveElearning()
        vm.connectMensa("m.rossi", "TempPw1!")
        advanceUntilIdle()
    }

    private fun kotlinx.coroutines.test.TestScope.reachLibraryStep(vm: OnboardingViewModel, callback: MoodleAuthCallback) {
        runCurrent()
        vm.reachEsse3()
        vm.setEmail("m.rossi")
        vm.setEsse3Password("secret")
        vm.connectEsse3()
        advanceUntilIdle()
        vm.finishEsse3SignIn()
        vm.passCareerAndCourses()
        vm.launchElearningBrowserLogin()
        callback.deliverCallbackUri("mybicocca://token=${encodedMoodleToken()}")
        advanceUntilIdle()
        vm.leaveElearning()
        vm.skipMensa()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Affluences)
    }

    @Test
    fun `mensa comes before the library step`() = runTest(dispatcher) {
        val (vm, _) = createViewModel()
        val steps = vm.uiState.value.steps
        assertThat(steps.indexOf(OnboardingStep.Mensa)).isLessThan(steps.indexOf(OnboardingStep.Affluences))
    }

    @Test
    fun `opening the library step with no bookings leaves only continue`() = runTest(dispatcher) {
        coEvery { requestLibraryEmailValidation("m.rossi@campus.unimib.it", ServiceSlot.Staged) } throws
            LibraryNoReservationsException("m.rossi@campus.unimib.it")
        val (vm, callback) = createViewModel()
        reachLibraryStep(vm, callback)

        vm.checkAffluencesBookings()
        assertThat(vm.uiState.value.affluencesBookings).isEqualTo(AffluencesBookings.Checking)
        advanceUntilIdle()

        assertThat(vm.uiState.value.affluencesBookings).isEqualTo(AffluencesBookings.None)
        assertThat(vm.uiState.value.affluencesState).isEqualTo(ServiceConnectionState.Idle)
        assertThat(vm.uiState.value.error).isNull()

        // Coming back to the step does not ask again.
        vm.previousStep()
        vm.nextStep()
        vm.checkAffluencesBookings()
        advanceUntilIdle()
        coVerify(exactly = 1) { requestLibraryEmailValidation(any(), any()) }

        vm.skipAffluences()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.CoffeecApp)
    }

    @Test
    fun `opening the library step with bookings sends the link and waits for it`() = runTest(dispatcher) {
        coEvery { requestLibraryEmailValidation("m.rossi@campus.unimib.it", ServiceSlot.Staged) } returns "req-1"
        coEvery { confirmLibraryEmailValidation("m.rossi@campus.unimib.it", "req-1", ServiceSlot.Staged) } returns true
        val (vm, callback) = createViewModel()
        reachLibraryStep(vm, callback)

        vm.checkAffluencesBookings()
        advanceUntilIdle()

        assertThat(vm.uiState.value.affluencesBookings).isEqualTo(AffluencesBookings.LinkSent)
        assertThat(vm.uiState.value.affluencesState).isEqualTo(ServiceConnectionState.AwaitingAction)
        assertThat(vm.uiState.value.affluencesPhase).isEqualTo(LibraryLoginPhase.AwaitingClick)

        vm.verifyAffluencesLink()
        advanceUntilIdle()
        assertThat(vm.uiState.value.affluencesState).isEqualTo(ServiceConnectionState.Connected)
    }

    @Test
    fun `a link already pending for the address is not sent again`() = runTest(dispatcher) {
        coEvery { getLibraryPendingState.pendingValidation(any()) } returns LibraryPendingValidation(
            email = "m.rossi@campus.unimib.it",
            requestUuid = "pending-uuid",
            createdAt = Instant.EPOCH,
        )
        val (vm, callback) = createViewModel()
        reachLibraryStep(vm, callback)

        vm.checkAffluencesBookings()
        advanceUntilIdle()

        assertThat(vm.uiState.value.affluencesBookings).isEqualTo(AffluencesBookings.LinkSent)
        coVerify(exactly = 0) { requestLibraryEmailValidation(any(), any()) }
    }

    @Test
    fun `a failed bookings check falls back to the usual sign-in`() = runTest(dispatcher) {
        coEvery { requestLibraryEmailValidation(any(), any()) } throws IOException("no internet")
        val (vm, callback) = createViewModel()
        reachLibraryStep(vm, callback)

        vm.checkAffluencesBookings()
        advanceUntilIdle()

        assertThat(vm.uiState.value.affluencesBookings).isEqualTo(AffluencesBookings.Unknown)
        assertThat(vm.uiState.value.affluencesState).isEqualTo(ServiceConnectionState.Idle)
        assertThat(vm.uiState.value.error).isNull()
    }

    @Test
    fun `a bookings check that takes too long falls back to the usual sign-in`() = runTest(dispatcher) {
        coEvery { requestLibraryEmailValidation(any(), any()) } coAnswers { awaitCancellation() }
        val (vm, callback) = createViewModel()
        reachLibraryStep(vm, callback)

        vm.checkAffluencesBookings()
        advanceTimeBy(AFFLUENCES_CHECK_TIMEOUT_MS - 1)
        assertThat(vm.uiState.value.affluencesBookings).isEqualTo(AffluencesBookings.Checking)
        advanceTimeBy(2)
        runCurrent()

        assertThat(vm.uiState.value.affluencesBookings).isEqualTo(AffluencesBookings.Unknown)
        assertThat(vm.uiState.value.affluencesState).isEqualTo(ServiceConnectionState.Idle)
    }

    @Test
    fun `esse3 outage shows the error screen and retry repeats the sign-in`() = runTest(dispatcher) {
        coEvery { verifyEsse3SignIn("m.rossi@campus.unimib.it", "secret") } returnsMany listOf(
            Esse3VerificationResult.Failure(SignInFailure.NoConnection),
            Esse3VerificationResult.Success(verifiedEsse3),
        )

        val (vm, _) = createViewModel()
        runCurrent()
        vm.reachEsse3()
        vm.setEmail("m.rossi")
        vm.setEsse3Password("secret")
        vm.connectEsse3()
        advanceUntilIdle()
        vm.passCareerAndCourses()

        // Only wrong credentials stay inline under the fields.
        assertThat(vm.uiState.value.esse3Error).isNull()
        assertThat(vm.uiState.value.esse3CredentialsRejected).isFalse()
        assertThat(vm.uiState.value.error).isEqualTo(OnboardingError.Esse3Failed(SignInFailure.NoConnection))

        vm.retryError()
        advanceUntilIdle()
        assertThat(vm.uiState.value.error).isNull()
        assertThat(vm.uiState.value.esse3State).isEqualTo(ServiceConnectionState.Connected)
    }

    @Test
    fun `first launch resumes at the saved step and email`() = runTest(dispatcher) {
        every { onboardingProgress.progress } returns flowOf(
            OnboardingProgress(
                mode = OnboardingMode.FirstLaunch.name,
                step = OnboardingStep.Esse3.name,
                email = "m.rossi@campus.unimib.it",
            ),
        )

        val (vm, _) = createViewModel()
        advanceUntilIdle()

        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Esse3)
        assertThat(vm.uiState.value.emailInput).isEqualTo("m.rossi@campus.unimib.it")
    }

    @Test
    fun `a flow left past Esse3 resumes at Esse3, since the sign-ins did not survive`() = runTest(dispatcher) {
        every { onboardingProgress.progress } returns flowOf(
            OnboardingProgress(
                mode = OnboardingMode.FirstLaunch.name,
                step = OnboardingStep.CoffeecApp.name,
                email = "m.rossi@campus.unimib.it",
            ),
        )

        val (vm, _) = createViewModel()
        advanceUntilIdle()

        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.Esse3)
        assertThat(vm.uiState.value.emailInput).isEqualTo("m.rossi@campus.unimib.it")
    }

    private fun kotlinx.coroutines.test.TestScope.reachCoffeecAppStep(vm: OnboardingViewModel, callback: MoodleAuthCallback) {
        reachLibraryStep(vm, callback)
        vm.skipAffluences()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.CoffeecApp)
    }

    @Test
    fun `coffeecapp sign-in is staged, offers to save, then opens the tag setup`() = runTest(dispatcher) {
        coEvery { coffeecAppRepository.login("+393331234567", "goodpass", ServiceSlot.Staged) } returns
            CoffeecAppSession(phone = "+393331234567", uid = "u-1", wallet = CoffeecAppWallet(), tag = null)
        val (vm, callback) = createViewModel()
        reachCoffeecAppStep(vm, callback)
        assertThat(vm.uiState.value.steps).doesNotContain(OnboardingStep.CoffeecAppNfc)

        vm.setCoffeecAppPhone("333 123 4567")
        vm.setCoffeecAppPassword("goodpass")
        vm.connectCoffeecApp()
        advanceUntilIdle()

        assertThat(vm.uiState.value.coffeecAppState).isEqualTo(ServiceConnectionState.Connected)
        assertThat(vm.uiState.value.coffeecAppAwaitingSave).isTrue()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.CoffeecApp)
        assertThat(vm.uiState.value.steps).contains(OnboardingStep.CoffeecAppNfc)

        vm.finishCoffeecAppSignIn()
        assertThat(vm.uiState.value.coffeecAppPassword).isEmpty()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.CoffeecAppNfc)
        vm.nextStep()
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.AccountProtection)
    }

    @Test
    fun `a device that cannot emulate a tag never gets the tag setup`() = runTest(dispatcher) {
        every { nfcTagEmulator.isNfcAvailable() } returns false
        coEvery { coffeecAppRepository.login("+393331234567", "goodpass", ServiceSlot.Staged) } returns
            CoffeecAppSession(phone = "+393331234567", uid = "u-1", wallet = CoffeecAppWallet(), tag = null)
        val (vm, callback) = createViewModel()
        reachCoffeecAppStep(vm, callback)

        vm.setCoffeecAppPhone("333 123 4567")
        vm.setCoffeecAppPassword("goodpass")
        vm.connectCoffeecApp()
        advanceUntilIdle()
        vm.finishCoffeecAppSignIn()

        assertThat(vm.uiState.value.steps).doesNotContain(OnboardingStep.CoffeecAppNfc)
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.AccountProtection)
    }

    @Test
    fun `wrong coffeecapp credentials stay on the sheet with an inline error`() = runTest(dispatcher) {
        coEvery { coffeecAppRepository.login(any(), "wrong", ServiceSlot.Staged) } throws CoffeecAppInvalidCredentialsException()
        val (vm, callback) = createViewModel()
        reachCoffeecAppStep(vm, callback)

        vm.setCoffeecAppPhone("333 123 4567")
        vm.setCoffeecAppPassword("wrong")
        vm.connectCoffeecApp()
        advanceUntilIdle()

        assertThat(vm.uiState.value.coffeecAppState).isEqualTo(ServiceConnectionState.Idle)
        assertThat(vm.uiState.value.coffeecAppLoginError).isEqualTo(CoffeecAppLoginError.InvalidCredentials)
        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.CoffeecApp)

        // Typing again clears the error.
        vm.setCoffeecAppPassword("other")
        assertThat(vm.uiState.value.coffeecAppLoginError).isNull()
    }

    @Test
    fun `an invalid coffeecapp phone number never reaches the server`() = runTest(dispatcher) {
        val (vm, callback) = createViewModel()
        reachCoffeecAppStep(vm, callback)

        vm.setCoffeecAppPhone("12")
        vm.setCoffeecAppPassword("goodpass")
        vm.connectCoffeecApp()
        advanceUntilIdle()

        assertThat(vm.uiState.value.coffeecAppLoginError).isEqualTo(CoffeecAppLoginError.InvalidPhone)
        coVerify(exactly = 0) { coffeecAppRepository.login(any(), any(), any()) }
    }

    @Test
    fun `skipping coffeecapp skips the tag setup and drops anything staged`() = runTest(dispatcher) {
        val (vm, callback) = createViewModel()
        reachCoffeecAppStep(vm, callback)

        vm.skipCoffeecApp()
        advanceUntilIdle()

        assertThat(vm.uiState.value.currentStep).isEqualTo(OnboardingStep.AccountProtection)
        assertThat(vm.uiState.value.steps).doesNotContain(OnboardingStep.CoffeecAppNfc)
        coVerify { coffeecAppRepository.discardStagedSignIn() }
    }
}
