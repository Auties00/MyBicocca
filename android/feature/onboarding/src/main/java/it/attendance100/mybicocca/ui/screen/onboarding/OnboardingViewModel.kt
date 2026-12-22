package it.attendance100.mybicocca.ui.screen.onboarding

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.core.nfc.NfcTagEmulator
import it.attendance100.mybicocca.core.nfc.canEverEmulate
import it.attendance100.mybicocca.data.auth.ElearningAuthenticator
import it.attendance100.mybicocca.data.auth.ElearningLogin
import it.attendance100.mybicocca.data.auth.MoodleAuthCallback
import it.attendance100.mybicocca.data.local.settings.NotificationSettingsStore
import it.attendance100.mybicocca.data.local.settings.OnboardingProgressStore
import it.attendance100.mybicocca.data.notification.NotificationPermissions
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.ElearningVerificationResult
import it.attendance100.mybicocca.domain.model.account.Esse3VerificationResult
import it.attendance100.mybicocca.domain.model.account.SignInFailure
import it.attendance100.mybicocca.domain.model.account.SignInResult
import it.attendance100.mybicocca.domain.model.account.VerifiedElearningSession
import it.attendance100.mybicocca.domain.model.account.VerifiedEsse3Session
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.isOpen
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarLinkResult
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.EventSource
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarDefinition
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarKind
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarLinkCodec
import it.attendance100.mybicocca.domain.repository.ProgrammeOfferRepository
import it.attendance100.mybicocca.domain.usecase.calendar.ManageExternalCalendarsUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.UpdateCalendarSettingsUseCase
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport.CalendarImportState
import it.attendance100.mybicocca.domain.model.courseselection.CourseCatalog
import it.attendance100.mybicocca.domain.model.courseselection.CourseSearchResult
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelection
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelectionDraft
import it.attendance100.mybicocca.domain.model.courseselection.CourseSession
import it.attendance100.mybicocca.domain.model.courseselection.ElearningEnrolment
import it.attendance100.mybicocca.domain.model.courseselection.ElearningSpace
import it.attendance100.mybicocca.domain.model.courseselection.OfferedCourse
import it.attendance100.mybicocca.domain.model.courseselection.SelectedCourse
import it.attendance100.mybicocca.domain.model.courseselection.SplitChoice
import it.attendance100.mybicocca.domain.model.mensa.asMensaLoginEmail
import it.attendance100.mybicocca.domain.repository.LibraryNoReservationsException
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
import it.attendance100.mybicocca.ui.component.credentials.FilledCredentials
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.LibraryLoginFeedback
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.LibraryLoginPhase
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout
import java.util.UUID
import javax.inject.Inject
import it.attendance100.mybicocca.domain.repository.CoffeecAppRepository
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppResetPasswordChannel
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSignUpRequest
import it.attendance100.mybicocca.domain.model.coffeecapp.normalizeCoffeecAppPhone
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppLoginError
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.coffeecAppLoginErrorFor
import it.attendance100.mybicocca.domain.model.phone.DialRegions

sealed interface OnboardingError {
    /** An Esse3 failure the user can't fix by retyping; wrong credentials stay inline. */
    data class Esse3Failed(val reason: SignInFailure) : OnboardingError
    data class ElearningFailed(val reason: SignInFailure) : OnboardingError
    /** Moodle signed in as [elearning], not the [esse3] account the rest of the sign-in uses. */
    data class ElearningAccountMismatch(val esse3: String, val elearning: String) : OnboardingError
    data object ElearningBrowserUnavailable : OnboardingError
    data class AffluencesSendFailed(val cause: Throwable) : OnboardingError
    data class AffluencesVerifyFailed(val cause: Throwable) : OnboardingError
    data object AffluencesLinkNotOpened : OnboardingError
    data class MensaLoginFailed(val cause: Throwable) : OnboardingError
    data class CommitFailed(val reason: SignInFailure) : OnboardingError
}

/** The calendar sources of a career, which following it shows or hides. */
private val CAREER_SOURCES = listOf(EventSource.LESSON, EventSource.EXAM, EventSource.DEADLINE)

/** How long the Library step waits for Affluences before offering the usual sign-in. */
const val AFFLUENCES_CHECK_TIMEOUT_MS = 8_000L

sealed interface OnboardingEvent {
    /** [private] opens the tab without the browser's cookies, so Moodle cannot reuse a signed-in session. */
    data class OpenCustomTab(val url: String, val private: Boolean = false) : OnboardingEvent
    /** Opens a page in the browser: the e-learning space the app could not subscribe to itself. */
    data class OpenUrl(val url: String) : OnboardingEvent
    data class Completed(val account: Account) : OnboardingEvent
}

@HiltViewModel
class OnboardingViewModel @Inject constructor(
    private val elearningAuthenticator: ElearningAuthenticator,
    private val moodleAuthCallback: MoodleAuthCallback,
    private val verifyEsse3SignIn: VerifyEsse3SignInUseCase,
    private val verifyElearningSignIn: VerifyElearningSignInUseCase,
    private val completeSignIn: CompleteSignInUseCase,
    private val requestLibraryEmailValidation: RequestLibraryEmailValidationUseCase,
    private val confirmLibraryEmailValidation: ConfirmLibraryEmailValidationUseCase,
    private val getLibraryPendingState: GetLibraryPendingStateUseCase,
    private val libraryRepository: LibraryRepository,
    private val mensaRepository: MensaRepository,
    private val coffeecAppRepository: CoffeecAppRepository,
    private val setAppLockEnabled: SetAppLockEnabledUseCase,
    private val setLockTimeoutMinutes: SetLockTimeoutUseCase,
    private val setSecureScreenEnabled: SetSecureScreenUseCase,
    private val unlockApp: UnlockAppUseCase,
    private val notificationPermissions: NotificationPermissions,
    private val notificationSettings: NotificationSettingsStore,
    private val onboardingProgress: OnboardingProgressStore,
    private val nfcTagEmulator: NfcTagEmulator,
    private val getCourseCatalog: GetCourseCatalogUseCase,
    private val getCourseElearningSpaces: GetCourseElearningSpacesUseCase,
    private val subscribeToElearningSpace: SubscribeToElearningSpaceUseCase,
    private val saveCourseSelection: SaveCourseSelectionUseCase,
    private val releaseStagedCourseSession: ReleaseStagedCourseSessionUseCase,
    private val programmeOffers: ProgrammeOfferRepository,
    private val manageExternalCalendars: ManageExternalCalendarsUseCase,
    private val calendarSettings: UpdateCalendarSettingsUseCase,
) : ViewModel() {

    private val _uiState = MutableStateFlow(freshState(OnboardingMode.FirstLaunch))
    val uiState: StateFlow<OnboardingUiState> = _uiState.asStateFlow()

    private val _events = Channel<OnboardingEvent>(Channel.BUFFERED)
    val events: Flow<OnboardingEvent> = _events.receiveAsFlow()

    private var verifiedEsse3: VerifiedEsse3Session? = null

    /** What the password manager filled into the Esse3 fields; see [FilledCredentials]. */
    private val esse3Filled = FilledCredentials(OnboardingUiState::normalizeEmail)

    private var verifiedElearning: VerifiedElearningSession? = null
    private var affluencesRequestUuid: String? = null
    private var affluencesPendingEmail: String? = null
    private var affluencesSilentCheckJob: Job? = null
    private val courseJobs = HashMap<CareerId, Job>()
    private val courseYearRetryJobs = HashMap<Pair<CareerId, Int>, Job>()
    private var elearningCoursesJob: Job? = null
    private val elearningYearRetryJobs = HashMap<Int, Job>()

    init {
        viewModelScope.launch {
            restoreProgress()
            _uiState
                .map {
                    OnboardingProgressSnapshot(
                        mode = it.mode,
                        step = it.currentStep,
                        email = it.emailInput.trim(),
                        completed = it.completed,
                    )
                }
                .distinctUntilChanged()
                .collect { progress ->
                    if (progress.mode != OnboardingMode.FirstLaunch) return@collect
                    if (progress.completed) {
                        onboardingProgress.clear()
                    } else {
                        onboardingProgress.save(progress.mode.name, progress.step.name, progress.email)
                    }
                }
        }
        viewModelScope.launch {
            moodleAuthCallback.results.collect { login ->
                val state = _uiState.value
                if (state.currentStep == OnboardingStep.Elearning &&
                    state.elearningState == ServiceConnectionState.AwaitingAction &&
                    moodleAuthCallback.consume(login)
                ) {
                    verifyElearningCallback(login)
                }
            }
        }
    }

    /**
     * Continues where the first-launch flow was left. Only the step and address are restored:
     * verified sessions and passwords live in memory, and every step after Esse3 ends in a save
     * that needs them, so a flow left past Esse3 resumes at Esse3 with the address filled in.
     */
    private suspend fun restoreProgress() {
        // The restored state starts signed out of CoffeecApp, so tokens staged before the restart
        // would otherwise be adopted without the user seeing them.
        runCatching { coffeecAppRepository.discardStagedSignIn() }
        val saved = onboardingProgress.progress.first() ?: return
        if (saved.mode != OnboardingMode.FirstLaunch.name) return
        val step = runCatching { OnboardingStep.valueOf(saved.step) }.getOrNull() ?: return
        _uiState.update { state ->
            if (state.mode != OnboardingMode.FirstLaunch) return@update state
            val index = state.steps.indexOf(step)
            if (index < 0) return@update state
            val resumeAt = minOf(index, state.steps.indexOf(OnboardingStep.Esse3).takeIf { it >= 0 } ?: index)
            state.copy(stepIndex = resumeAt, emailInput = saved.email)
        }
    }

    fun configure(mode: OnboardingMode) {
        val current = _uiState.value
        if (current.mode == mode && !current.completed) return
        reset(mode)
    }

    fun reset(mode: OnboardingMode = _uiState.value.mode) {
        clearStagedState()
        // Library and Fresh & Natural sign-ins wait in the staging slot until the account is saved,
        // so a flow that was left drops whatever it had staged.
        viewModelScope.launch {
            runCatching { libraryRepository.discardStagedSignIn() }
            runCatching { mensaRepository.discardStagedSignIn() }
            runCatching { coffeecAppRepository.discardStagedSignIn() }
            if (mode == OnboardingMode.FirstLaunch) onboardingProgress.clear()
            runCatching { releaseStagedCourseSession() }
        }
        _uiState.value = freshState(mode)
    }

    private fun freshState(mode: OnboardingMode) = OnboardingUiState(
        mode = mode,
        askNotifications = notificationPermissions.needsPermissionRequest(),
        offerTagEmulation = nfcTagEmulator.canEverEmulate(),
    )

    /**
     * Records the notification answer, whichever it was, and moves on. Recording it also keeps the
     * app's own permission dialog from asking again once the user is in.
     */
    fun finishNotificationsStep() {
        viewModelScope.launch { notificationSettings.setPermissionAsked() }
        _uiState.update { state ->
            if (state.currentStep == OnboardingStep.Notifications) advanceStep(state) else state
        }
    }

    fun setEmail(value: String) {
        esse3Filled.onEmailChange(_uiState.value.emailInput, value)
        _uiState.update {
            it.copy(
                emailInput = value,
                emailError = false,
                esse3Error = null,
                esse3CredentialsRejected = false,
            )
        }
    }

    fun setEsse3Password(value: String) {
        esse3Filled.onPasswordChange(_uiState.value.esse3Password, value, _uiState.value.emailInput)
        _uiState.update {
            it.copy(
                esse3Password = value,
                esse3Error = null,
                esse3CredentialsRejected = false,
            )
        }
    }

    fun setMensaEmail(value: String) {
        _uiState.update { it.copy(mensaEmailInput = value) }
    }

    fun setMensaPassword(value: String) {
        _uiState.update { it.copy(mensaPassword = value) }
    }

    fun nextStep() {
        _uiState.update { state ->
            when (state.currentStep) {
                OnboardingStep.Theme -> if (state.themeStage == ThemeStage.Palette) {
                    return@update state.copy(
                        themeStage = ThemeStage.Brightness,
                        themeStageForward = true,
                    )
                }
                OnboardingStep.Courses -> {
                    val years = state.coursesInView.catalog?.years.orEmpty()
                    if (years.size > 1 && state.coursesYearIndex < years.lastIndex) {
                        return@update state.copy(
                            coursesYearIndex = state.coursesYearIndex + 1,
                            coursesYearForward = true,
                        )
                    }
                }
                OnboardingStep.ElearningCourses -> {
                    val count = state.elearningCourses.yearCount
                    if (count > 1 && state.elearningCoursesYearIndex < count - 1) {
                        return@update state.copy(
                            elearningCoursesYearIndex = state.elearningCoursesYearIndex + 1,
                            elearningCoursesYearForward = true,
                        )
                    }
                }
                else -> Unit
            }
            advanceStep(state)
        }
        onStepEntered()
    }

    /** Starts what the step just reached shows: both course steps read the network. */
    private fun onStepEntered() {
        when (_uiState.value.currentStep) {
            OnboardingStep.Courses -> loadCoursesInView()
            OnboardingStep.ElearningCourses -> loadElearningCourses(force = false)
            else -> Unit
        }
    }


    fun previousStep() {
        _uiState.update { state ->
            if (state.hasInFlightWork) return@update state
            when (state.currentStep) {
                OnboardingStep.Theme -> if (state.themeStage == ThemeStage.Brightness) {
                    return@update state.copy(
                        themeStage = ThemeStage.Palette,
                        themeStageForward = false,
                    )
                }
                OnboardingStep.Courses -> if (state.coursesYearIndex > 0) {
                    return@update state.copy(
                        coursesYearIndex = state.coursesYearIndex - 1,
                        coursesYearForward = false,
                    )
                }
                OnboardingStep.ElearningCourses -> if (state.elearningCoursesYearIndex > 0) {
                    return@update state.copy(
                        elearningCoursesYearIndex = state.elearningCoursesYearIndex - 1,
                        elearningCoursesYearForward = false,
                    )
                }
                OnboardingStep.AccountProtection -> when (state.protectionStage) {
                    ProtectionStage.AskPrivateScreen -> return@update state.copy(
                        protectionStage = ProtectionStage.AskTimeout,
                        protectionStageForward = false,
                    )
                    ProtectionStage.AskTimeout -> return@update state.copy(
                        protectionStage = ProtectionStage.AskLock,
                        protectionStageForward = false,
                    )
                    ProtectionStage.AskLock -> Unit
                }
                else -> Unit
            }
            if (state.stepIndex <= 0) state
            else {
                val previous = state.copy(stepIndex = state.stepIndex - 1, navigatingForward = false)
                when (previous.currentStep) {
                    OnboardingStep.Theme -> previous.copy(
                        themeStage = ThemeStage.Brightness,
                        themeStageForward = false,
                    )
                    OnboardingStep.Courses -> previous.copy(
                        coursesYearIndex = (previous.coursesInView.catalog?.years?.lastIndex ?: 0).coerceAtLeast(0),
                        coursesYearForward = false,
                    )
                    OnboardingStep.ElearningCourses -> previous.copy(
                        elearningCoursesYearIndex = (previous.elearningCourses.yearCount - 1).coerceAtLeast(0),
                        elearningCoursesYearForward = false,
                    )
                    else -> previous
                }
            }
        }
    }

    fun connectEsse3() {
        val state = _uiState.value
        if (state.esse3State == ServiceConnectionState.Loading || state.esse3Password.isBlank()) return
        if (!state.isEmailValid) {
            _uiState.update { it.copy(emailError = true, esse3Error = null) }
            return
        }
        val email = state.normalizedEmail
        val password = state.esse3Password
        viewModelScope.launch {
            _uiState.update {
                it.copy(
                    esse3State = ServiceConnectionState.Loading,
                    emailError = false,
                    esse3Error = null,
                    esse3CredentialsRejected = false,
                )
            }
            when (val result = verifyEsse3SignIn(email, password)) {
                is Esse3VerificationResult.Success -> {
                    val identityChanged = verifiedEsse3?.username != result.session.username
                    verifiedEsse3 = result.session
                    if (identityChanged) {
                        clearDownstreamSessions()
                    }
                    // The step advances from finishEsse3SignIn, once the sheet has offered to save
                    // the credentials the fields still hold. A password the manager filled in is
                    // already saved there, so the step moves on without asking again.
                    val offerSave = !esse3Filled.matches(email, password)
                    val careers = result.session.academic.careers
                    _uiState.update { current ->
                        val connected = current.copy(
                            esse3State = ServiceConnectionState.Connected,
                            esse3AwaitingSave = offerSave,
                            esse3Error = null,
                            esse3CredentialsRejected = false,
                            careers = careers,
                            followedCareerIds = current.followedCareerIds
                                .filter { id -> !identityChanged && careers.any { it.id == id } }
                                .toSet()
                                .ifEmpty { OnboardingUiState.defaultFollowed(careers) },
                            courses = if (identityChanged) emptyMap() else current.courses,
                            coursesCareerId = null,
                            elearningCourses = if (identityChanged) ElearningCoursesStepState() else current.elearningCourses,
                            elearningState = if (identityChanged) ServiceConnectionState.Idle else current.elearningState,
                            elearningUsername = if (identityChanged) null else current.elearningUsername,
                            affluencesState = if (identityChanged) ServiceConnectionState.Idle else current.affluencesState,
                            affluencesPhase = if (identityChanged) LibraryLoginPhase.EnterEmail else current.affluencesPhase,
                            affluencesFeedback = if (identityChanged) null else current.affluencesFeedback,
                            affluencesEmailInput = if (identityChanged) "" else current.affluencesEmailInput,
                            affluencesEditingEmail = if (identityChanged) false else current.affluencesEditingEmail,
                            affluencesNoBookingsEmail = if (identityChanged) null else current.affluencesNoBookingsEmail,
                            affluencesBookings = if (identityChanged) AffluencesBookings.Unchecked else current.affluencesBookings,
                            affluencesCheckedEmail = if (identityChanged) "" else current.affluencesCheckedEmail,
                        )
                        when {
                            offerSave -> connected
                            connected.currentStep == OnboardingStep.Esse3 -> advanceStep(connected.copy(esse3Password = ""))
                            else -> connected.copy(esse3Password = "")
                        }
                    }
                    // The courses take several Esse3 calls: they start loading while the student
                    // is still on the career step, the career the Courses step opens on first.
                    _uiState.update { it.copy(coursesCareerId = it.followedCareers.firstOrNull()?.id) }
                    loadCoursesInView()
                }

                is Esse3VerificationResult.Failure -> {
                    val rejected = result.reason is SignInFailure.BadCredentials
                    _uiState.update {
                        it.copy(
                            esse3State = ServiceConnectionState.Idle,
                            esse3Error = if (rejected) result.reason else null,
                            esse3CredentialsRejected = rejected,
                            error = if (rejected) it.error else OnboardingError.Esse3Failed(result.reason),
                        )
                    }
                }
            }
        }
    }

    /** Clears the password and leaves the Esse3 step once the save-password prompt is over. */
    fun finishEsse3SignIn() {
        _uiState.update { current ->
            if (!current.esse3AwaitingSave) return@update current
            val updated = current.copy(esse3AwaitingSave = false, esse3Password = "")
            if (updated.currentStep == OnboardingStep.Esse3) advanceStep(updated) else updated
        }
    }

    /**
     * Ticks or unticks [careerId] on the Careers step. At least one career stays followed. The
     * courses of a career ticked again are kept from before.
     */
    fun toggleCareer(careerId: CareerId) {
        _uiState.update { state ->
            if (state.careers.none { it.id == careerId }) return@update state
            val followed = if (careerId in state.followedCareerIds) state.followedCareerIds - careerId else state.followedCareerIds + careerId
            if (followed.isEmpty()) return@update state
            val updated = state.copy(followedCareerIds = followed)
            updated.copy(coursesCareerId = updated.coursesCareerId?.takeIf { it in followed } ?: updated.followedCareers.firstOrNull()?.id)
        }
        loadNextCourses()
    }

    /** Shows the courses of [careerId] on the Courses step, reading them first if they were not. */
    fun showCoursesOf(careerId: CareerId) {
        val state = _uiState.value
        if (careerId !in state.followedCareerIds || state.coursesCareerId == careerId) return
        _uiState.update { it.copy(coursesCareerId = careerId, coursesYearIndex = 0, coursesYearForward = true) }
        loadCourses(careerId, force = false)
    }

    /** The sign-in the course steps read as: verified here, saved only when onboarding ends. */
    private fun courseSession(): CourseSession.Staged? =
        verifiedEsse3?.let { CourseSession.Staged(it, verifiedElearning) }

    // Onboarding only offers the courses still to pass; the calendar's own course picker lists them all.
    private fun OnboardingUiState.withCourses(careerId: CareerId, change: (CoursesStepState) -> CoursesStepState) =
        copy(
            courses = courses + (
                careerId to change(courses[careerId] ?: CoursesStepState(careerId = careerId))
                    .let { step -> step.copy(catalog = step.catalog?.withoutPassed()) }
                ),
        )

    /** The courses of the career the Courses step shows; the other followed careers follow. */
    private fun loadCoursesInView() {
        _uiState.value.coursesCareerId?.let { loadCourses(it, force = false) } ?: loadNextCourses()
    }

    /**
     * Reads the courses of the next followed career not read yet, in the order the careers are
     * listed, unless one is being read already: one career at a time keeps the reads within the
     * credential's Esse3 budget, and the career on screen always goes first ([showCoursesOf]).
     */
    private fun loadNextCourses() {
        if (courseJobs.values.any { it.isActive }) return
        val state = _uiState.value
        val next = state.followedCareers.firstOrNull { state.courses[it.id] == null } ?: return
        loadCourses(next.id, force = false)
    }

    /**
     * Loads the courses of [careerId], unless they are loaded or loading already, then moves on
     * to the next followed career. Reads the fast study plan outline first so all year sub-pages
     * are known immediately, then loads editions and EasyStaff splits one year at a time starting
     * with the year currently on screen so no list ever rearranges after appearing.
     */
    private fun loadCourses(careerId: CareerId, force: Boolean) {
        val state = _uiState.value
        val session = courseSession() ?: return
        val career = state.careers.firstOrNull { it.id == careerId } ?: return
        val current = state.courses[careerId]
        if (!force && current != null && (current.loading || current.catalog != null)) return
        courseJobs.remove(careerId)?.cancel()
        courseYearRetryJobs.keys.filter { it.first == careerId }.forEach { courseYearRetryJobs.remove(it)?.cancel() }
        _uiState.update { it.copy(courses = it.courses + (careerId to CoursesStepState(careerId = careerId, loading = true))) }
        courseJobs[careerId] = viewModelScope.launch {
            try {
                val outline = try {
                    getCourseCatalog.outline(session, career, force).withoutPassed()
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Throwable) {
                    null
                }
                if (outline != null) {
                    val outlineYears = outline.years
                    if (outlineYears.isEmpty()) {
                        _uiState.update { latest ->
                            latest.withCourses(careerId) {
                                it.copy(
                                    loading = false,
                                    error = null,
                                    catalog = outline.copy(outline = false),
                                    loadedYears = emptySet(),
                                    loadingYears = emptySet(),
                                    yearErrors = emptyMap(),
                                )
                            }
                        }
                    } else {
                        val initialActiveYear = activeCourseYearOf(careerId, outlineYears.map { it.courseYear })
                        _uiState.update { latest ->
                            latest.withCourses(careerId) {
                                it.copy(
                                    loading = false,
                                    error = null,
                                    catalog = outline,
                                    draft = CourseSelectionDraft(),
                                    loadedYears = emptySet(),
                                    loadingYears = setOf(initialActiveYear),
                                    yearErrors = emptyMap(),
                                )
                            }
                        }
                        loadCourseYearsInPriorityOrder(session, career, force)
                    }
                } else {
                    val catalog = getCourseCatalog(session, career, force).withoutPassed()
                    val draft = CourseSelectionDraft.defaultOf(catalog)
                    // The timetables of the courses still to pass say which splits have lessons. They
                    // are slower than Esse3, so the list is usable while they load.
                    val splits = catalog.splitsToLoad(draft.checked)
                    val allYears = catalog.years.map { it.courseYear }.toSet()
                    _uiState.update { latest ->
                        latest.withCourses(careerId) {
                            it.copy(
                                loading = false,
                                error = null,
                                catalog = catalog.awaitingSplits(splits),
                                draft = draft,
                                loadedYears = allYears,
                                loadingYears = emptySet(),
                                yearErrors = emptyMap(),
                            )
                        }
                    }
                    if (splits.isNotEmpty()) readCourseSplits(session, career, catalog, splits, untouched = draft)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                _uiState.update { latest ->
                    latest.withCourses(careerId) {
                        it.copy(
                            loading = false,
                            error = e,
                            catalog = it.catalog?.takeIf { c -> !c.outline },
                            loadingYears = emptySet(),
                        )
                    }
                }
            }
            courseJobs.remove(careerId)
            loadNextCourses()
        }
    }

    /** Picks the visible year of [careerId] when it is on screen, else its first year. */
    private fun activeCourseYearOf(careerId: CareerId, yearKeys: List<Int>): Int {
        val latest = _uiState.value
        return if (latest.coursesCareerId == careerId) {
            yearKeys.getOrNull(latest.coursesYearIndex.coerceIn(0, yearKeys.lastIndex)) ?: yearKeys.first()
        } else {
            yearKeys.first()
        }
    }

    /** Loads every unloaded year of [career] one at a time, always prioritizing the year on screen. */
    private suspend fun loadCourseYearsInPriorityOrder(
        session: CourseSession,
        career: Career,
        force: Boolean,
    ) {
        val attempted = HashSet<Int>()
        while (true) {
            val latest = _uiState.value
            val step = latest.courses[career.id] ?: break
            val cat = step.catalog ?: break
            val yearKeys = cat.years.map { it.courseYear }
            val remaining = yearKeys.filter { it !in step.loadedYears && it !in attempted }
            if (remaining.isEmpty()) break
            val active = if (latest.coursesCareerId == career.id) {
                yearKeys.getOrNull(latest.coursesYearIndex.coerceIn(0, yearKeys.lastIndex))
            } else {
                null
            }
            val nextYear = active?.takeIf { it in remaining } ?: remaining.first()
            attempted += nextYear
            fetchAndApplyCourseYear(session, career, nextYear, force)
        }
    }

    /**
     * Fetches editions and EasyStaff splits for a single [courseYear] and merges ONLY that year
     * atomically into state so other years and user edits on already-loaded years are untouched.
     */
    private suspend fun fetchAndApplyCourseYear(
        session: CourseSession,
        career: Career,
        courseYear: Int,
        force: Boolean,
    ) {
        val careerId = career.id
        _uiState.update { latest ->
            latest.withCourses(careerId) { step ->
                step.copy(
                    loadingYears = step.loadingYears + courseYear,
                    yearErrors = step.yearErrors - courseYear,
                )
            }
        }
        try {
            val baseCatalog = _uiState.value.courses[careerId]?.catalog ?: return
            val withEditions = getCourseCatalog.year(session, career, baseCatalog, courseYear, force)
            val yearCourses = withEditions.courses.filter { it.course.courseYear == courseYear }
            val yearCatalog = CourseCatalog(
                careerId = careerId,
                currentAcademicYear = withEditions.currentAcademicYear,
                today = withEditions.today,
                courses = yearCourses,
                outline = false,
            )
            val initialDefaults = CourseSelectionDraft.defaultOf(yearCatalog)
            val yearSplits = yearCatalog.splitsToLoad(initialDefaults.checked)
            val finalYearCatalog = if (yearSplits.isEmpty()) {
                yearCatalog
            } else {
                val loadedSplits = try {
                    getCourseCatalog.splits(session, career, yearCatalog, yearSplits)
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Throwable) {
                    null
                }
                yearCatalog.withSplits(loadedSplits, yearSplits)
            }
            val finalDefaults = CourseSelectionDraft.defaultOf(finalYearCatalog)
            val updatedByCode = finalYearCatalog.courses.associateBy { it.activityCode }
            val yearCodes = updatedByCode.keys
            _uiState.update { latest ->
                latest.withCourses(careerId) { step ->
                    val listed = step.catalog ?: withEditions
                    val mergedCourses = listed.courses.map { c -> updatedByCode[c.activityCode] ?: c }
                    val newLoaded = step.loadedYears + courseYear
                    val allYearKeys = listed.years.map { it.courseYear }.toSet()
                    val allLoaded = allYearKeys.isNotEmpty() && allYearKeys.all { it in newLoaded }
                    val mergedDraft = step.draft.copy(
                        checked = (step.draft.checked - yearCodes) + finalDefaults.checked,
                        splits = (step.draft.splits - yearCodes) + finalDefaults.splits,
                    )
                    step.copy(
                        loading = false,
                        error = null,
                        catalog = listed.copy(courses = mergedCourses, outline = !allLoaded),
                        draft = mergedDraft,
                        loadedYears = newLoaded,
                        loadingYears = step.loadingYears - courseYear,
                        yearErrors = step.yearErrors - courseYear,
                    )
                }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            _uiState.update { latest ->
                latest.withCourses(careerId) { step ->
                    step.copy(
                        loading = false,
                        loadingYears = step.loadingYears - courseYear,
                        yearErrors = step.yearErrors + (courseYear to e),
                    )
                }
            }
        }
    }

    fun retryCourses() {
        val state = _uiState.value
        val careerId = state.coursesCareerId ?: return
        val step = state.courses[careerId]
        val years = step?.catalog?.years.orEmpty()
        val activeYear = years.getOrNull(state.coursesYearIndex.coerceIn(0, years.lastIndex.coerceAtLeast(0)))?.courseYear
        if (step != null && activeYear != null && step.yearErrors[activeYear] != null) {
            val session = courseSession() ?: return
            val career = state.careers.firstOrNull { it.id == careerId } ?: return
            val key = careerId to activeYear
            courseYearRetryJobs.remove(key)?.cancel()
            courseYearRetryJobs[key] = viewModelScope.launch {
                try {
                    fetchAndApplyCourseYear(session, career, activeYear, force = true)
                } finally {
                    courseYearRetryJobs.remove(key)
                }
            }
        } else {
            loadCourses(careerId, force = true)
        }
    }

    /**
     * Reads which splits of [activityCodes] have lessons and lists the courses with them. A
     * draft still equal to [untouched] takes the default selection again, since the splits Esse3
     * names are checked against what is on offer. Failing leaves every split on offer.
     */
    private suspend fun readCourseSplits(
        session: CourseSession,
        career: Career,
        catalog: CourseCatalog,
        activityCodes: Set<String>,
        untouched: CourseSelectionDraft? = null,
    ) {
        val loaded = try {
            getCourseCatalog.splits(session, career, catalog, activityCodes)
        } catch (e: CancellationException) {
            throw e
        } catch (_: Throwable) {
            null
        }
        _uiState.update { latest ->
            val step = latest.courses[career.id]
            val listed = step?.catalog
            if (listed == null || (listed.outline && step.loadedYears.isEmpty())) latest
            else {
                val marked = listed.withSplits(loaded, activityCodes)
                latest.withCourses(career.id) {
                    it.copy(
                        catalog = marked,
                        draft = if (it.draft == untouched) CourseSelectionDraft.defaultOf(marked) else it.draft,
                    )
                }
            }
        }
    }

    /**
     * Reads the splits of a course whose timetable was left for later: a passed one the student
     * checks, or whose split picker they open. The course is one of the career on screen.
     */
    fun loadCourseSplits(activityCode: String) {
        val state = _uiState.value
        val session = courseSession() ?: return
        val career = state.careers.firstOrNull { it.id == state.coursesCareerId } ?: return
        val step = state.courses[career.id] ?: return
        val catalog = step.catalog ?: return
        val course = catalog.find(activityCode) ?: return
        if (!step.isYearReady(course.course.courseYear) || activityCode in catalog.pendingSplits) return
        val edition = course.shownEdition(catalog.currentAcademicYear) ?: return
        if (edition.published != null || !edition.mayBeSplit) return
        val asked = setOf(activityCode)
        _uiState.update { latest ->
            val listed = latest.courses[career.id]?.catalog
            if (listed == null) latest else latest.withCourses(career.id) { it.copy(catalog = listed.awaitingSplits(asked)) }
        }
        viewModelScope.launch { readCourseSplits(session, career, catalog, asked) }
    }

    /** The courses other programmes offer in [academicYear] by name, without the ones listed already. */
    suspend fun searchCourses(academicYear: Int, query: String): CourseSearchResult {
        val session = courseSession() ?: return CourseSearchResult(emptyList())
        val catalog = _uiState.value.coursesInView.catalog ?: return CourseSearchResult(emptyList())
        return getCourseCatalog.search(session, catalog, academicYear, query)
    }

    /** Lists [course], a course of another programme, in its year and checks it. Throws when Esse3 cannot be read. */
    suspend fun addCourse(course: OfferedCourse) {
        val state = _uiState.value
        val session = courseSession() ?: return
        val career = state.careers.firstOrNull { it.id == state.coursesCareerId } ?: return
        val step = state.courses[career.id] ?: return
        val catalog = step.catalog ?: return
        val targetCourseYear = catalog.courseYearOf(course.academicYear)
        if (!step.isYearReady(targetCourseYear)) return
        val added = getCourseCatalog.add(session, career, catalog, course).find(course.activityCode) ?: return
        _uiState.update { latest ->
            val currentStep = latest.courses[career.id]
            val listed = currentStep?.catalog
            if (listed == null || !currentStep.isYearReady(targetCourseYear)) latest
            else latest.withCourses(career.id) {
                it.copy(
                    catalog = if (listed.find(added.activityCode) != null) listed else listed.copy(courses = listed.courses + added),
                    draft = it.draft.check(added.activityCode),
                )
            }
        }
        loadCourseSplits(added.activityCode)
    }

    fun toggleCourse(activityCode: String) {
        val careerId = _uiState.value.coursesCareerId ?: return
        _uiState.update { state -> state.withCourses(careerId) { it.copy(draft = it.draft.toggle(activityCode)) } }
        if (_uiState.value.courses[careerId]?.draft?.isChecked(activityCode) == true) loadCourseSplits(activityCode)
    }

    fun setCourseSplit(activityCode: String, split: SplitChoice) {
        val careerId = _uiState.value.coursesCareerId ?: return
        _uiState.update { state -> state.withCourses(careerId) { it.copy(draft = it.draft.withSplit(activityCode, split)) } }
    }

    /**
     * Finds the e-learning spaces of the courses picked in every followed career, one year at a
     * time starting with the year currently on screen. With no course picked there is nothing to
     * look for.
     */
    private fun loadElearningCourses(force: Boolean) {
        val state = _uiState.value
        val session = courseSession()?.takeIf { it.elearning != null } ?: return
        val selections = state.selections
        val current = state.elearningCourses
        val alreadyStarted = current.selections == selections && (
            elearningCoursesJob?.isActive == true ||
                current.loading ||
                current.courses != null ||
                current.error != null ||
                current.loadedYears.isNotEmpty() ||
                current.yearErrors.isNotEmpty()
            )
        if (!force && alreadyStarted) return
        elearningCoursesJob?.cancel()
        elearningYearRetryJobs.values.forEach { it.cancel() }
        elearningYearRetryJobs.clear()
        if (selections.values.all { it.courses.isEmpty() }) {
            _uiState.update { it.copy(elearningCourses = ElearningCoursesStepState(selections = selections, courses = emptyList())) }
            return
        }
        val plan = buildElearningYearPlan(state, selections)
        val initialActiveYear = plan.plannedYears
            .getOrNull(state.elearningCoursesYearIndex.coerceIn(0, plan.plannedYears.lastIndex))
            ?.courseYear
        _uiState.update {
            it.copy(
                elearningCourses = ElearningCoursesStepState(
                    selections = selections,
                    loading = false,
                    plannedYears = plan.plannedYears,
                    loadedYears = emptySet(),
                    loadingYears = setOfNotNull(initialActiveYear),
                    yearErrors = emptyMap(),
                ),
            )
        }
        elearningCoursesJob = viewModelScope.launch {
            val attempted = HashSet<Int>()
            while (true) {
                val latest = _uiState.value
                val step = latest.elearningCourses
                if (step.selections != selections) break
                val yearKeys = plan.plannedYears.map { it.courseYear }
                val remaining = yearKeys.filter { it !in step.loadedYears && it !in attempted }
                if (remaining.isEmpty()) break
                val active = yearKeys.getOrNull(latest.elearningCoursesYearIndex.coerceIn(0, yearKeys.lastIndex))
                val nextYear = active?.takeIf { it in remaining } ?: remaining.first()
                attempted += nextYear
                fetchAndApplyElearningYear(
                    session = session,
                    selections = selections,
                    courseYear = nextYear,
                    careerSelections = plan.perYearSelections[nextYear].orEmpty(),
                )
            }
        }
    }

    private data class ElearningYearPlan(
        val plannedYears: List<ElearningPlannedYear>,
        val perYearSelections: Map<Int, List<Pair<Career, CourseSelection>>>,
    )

    private fun buildElearningYearPlan(
        state: OnboardingUiState,
        selections: Map<CareerId, CourseSelection>,
    ): ElearningYearPlan {
        data class Entry(
            val career: Career,
            val selected: SelectedCourse,
            val courseYear: Int,
            val offerYear: Int,
            val added: Boolean,
        )
        val entries = state.followedCareers.flatMap { career ->
            val selection = selections[career.id]?.takeIf { it.courses.isNotEmpty() } ?: return@flatMap emptyList()
            val catalog = state.courses[career.id]?.catalog
            selection.courses.map { selected ->
                val planCourse = catalog?.find(selected.activityCode)?.course
                Entry(
                    career = career,
                    selected = selected,
                    courseYear = planCourse?.courseYear ?: 0,
                    offerYear = planCourse?.offerYear ?: selected.added?.offerYear ?: 0,
                    added = planCourse?.added ?: (selected.added != null),
                )
            }
        }
        val byYear = entries.groupBy { it.courseYear }.toSortedMap()
        val plannedYears = byYear.map { (courseYear, yearEntries) ->
            val academicYear = yearEntries
                .filter { !it.added }
                .ifEmpty { yearEntries }
                .map { it.offerYear }
                .filter { it > 0 }
                .groupingBy { it }
                .eachCount()
                .entries
                .sortedWith(compareByDescending<Map.Entry<Int, Int>> { it.value }.thenBy { it.key })
                .firstOrNull()?.key ?: 0
            ElearningPlannedYear(
                courseYear = courseYear,
                academicYear = academicYear,
                courseCount = yearEntries.map { it.selected.activityCode }.distinct().size,
            )
        }
        val perYearSelections = byYear.mapValues { (_, yearEntries) ->
            yearEntries.groupBy { it.career }
                .map { (career, careerEntries) -> career to CourseSelection(careerEntries.map { it.selected }) }
        }
        return ElearningYearPlan(plannedYears, perYearSelections)
    }

    private suspend fun fetchAndApplyElearningYear(
        session: CourseSession,
        selections: Map<CareerId, CourseSelection>,
        courseYear: Int,
        careerSelections: List<Pair<Career, CourseSelection>>,
    ) {
        _uiState.update { latest ->
            if (latest.elearningCourses.selections != selections) latest
            else latest.copy(
                elearningCourses = latest.elearningCourses.copy(
                    loadingYears = latest.elearningCourses.loadingYears + courseYear,
                    yearErrors = latest.elearningCourses.yearErrors - courseYear,
                ),
            )
        }
        try {
            val yearCodes = careerSelections.flatMap { (_, sel) -> sel.courses.map { it.activityCode } }.toSet()
            val fetched = careerSelections.flatMap { (career, yearSelection) ->
                getCourseElearningSpaces(session, career, yearSelection)
            }
                .filter { it.activityCode in yearCodes }
                .distinctBy { it.activityCode }
            _uiState.update { latest ->
                val step = latest.elearningCourses
                if (step.selections != selections) latest
                else {
                    val kept = step.courses.orEmpty().filter { it.activityCode !in yearCodes }
                    latest.copy(
                        elearningCourses = step.copy(
                            loading = false,
                            error = null,
                            courses = (kept + fetched).distinctBy { it.activityCode },
                            loadedYears = step.loadedYears + courseYear,
                            loadingYears = step.loadingYears - courseYear,
                            yearErrors = step.yearErrors - courseYear,
                        ),
                    )
                }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            _uiState.update { latest ->
                val step = latest.elearningCourses
                if (step.selections != selections) latest
                else latest.copy(
                    elearningCourses = step.copy(
                        loading = false,
                        loadingYears = step.loadingYears - courseYear,
                        yearErrors = step.yearErrors + (courseYear to e),
                    ),
                )
            }
        }
    }

    fun retryElearningCourses() {
        val state = _uiState.value
        val step = state.elearningCourses
        val planned = step.plannedYears
        val activeYear = planned
            .getOrNull(state.elearningCoursesYearIndex.coerceIn(0, planned.lastIndex.coerceAtLeast(0)))
            ?.courseYear
        if (activeYear != null && step.yearErrors[activeYear] != null) {
            val session = courseSession()?.takeIf { it.elearning != null } ?: return
            val selections = step.selections ?: state.selections
            val plan = buildElearningYearPlan(state, selections)
            elearningYearRetryJobs.remove(activeYear)?.cancel()
            elearningYearRetryJobs[activeYear] = viewModelScope.launch {
                try {
                    fetchAndApplyElearningYear(
                        session = session,
                        selections = selections,
                        courseYear = activeYear,
                        careerSelections = plan.perYearSelections[activeYear].orEmpty(),
                    )
                } finally {
                    elearningYearRetryJobs.remove(activeYear)
                }
            }
        } else {
            loadElearningCourses(force = true)
        }
    }

    /** Subscribes to one space; when Moodle wants a key or refuses, its page opens in the browser. */
    fun subscribeToSpace(space: ElearningSpace) = subscribe(listOf(space), openPageOnFailure = true)

    /**
     * Subscribes to every open space of the student's own split. A space that cannot be
     * subscribed to stays open in the list, to be opened one at a time.
     */
    fun subscribeToAllSpaces() = subscribe(_uiState.value.elearningCourses.subscribable, openPageOnFailure = false)

    /** Subscribes to every open space of the student's own split on the current year sub-page. */
    fun subscribeToCurrentYearSpaces() {
        val state = _uiState.value
        val planned = state.elearningCourses.plannedYears
        val overviewYears = state.elearningCourses.overview()?.years.orEmpty()
        val spaces = if (planned.isNotEmpty()) {
            val targetCourseYear = planned
                .getOrNull(state.elearningCoursesYearIndex.coerceIn(0, planned.lastIndex))
                ?.courseYear
            val matched = overviewYears.firstOrNull { it.courseYear == targetCourseYear }
                ?: overviewYears.singleOrNull()?.takeIf { planned.size == 1 }
            matched?.subscribable.orEmpty()
        } else {
            overviewYears
                .getOrNull(state.elearningCoursesYearIndex.coerceIn(0, overviewYears.lastIndex.coerceAtLeast(0)))
                ?.subscribable
                ?: state.elearningCourses.subscribable
        }
        subscribe(spaces, openPageOnFailure = false)
    }

    private fun subscribe(spaces: List<ElearningSpace>, openPageOnFailure: Boolean) {
        val session = courseSession()?.takeIf { it.elearning != null } ?: return
        val busy = _uiState.value.elearningCourses.subscribing
        val pending = spaces
            .filter { it.enrolment == ElearningEnrolment.Open && it.courseId !in busy }
            .distinctBy { it.courseId }
        if (pending.isEmpty()) return
        _uiState.update {
            val ids = pending.map { space -> space.courseId }.toSet()
            it.copy(elearningCourses = it.elearningCourses.copy(subscribing = busy + ids, failed = it.elearningCourses.failed - ids))
        }
        viewModelScope.launch {
            pending.forEach { space ->
                val enrolled = try {
                    subscribeToElearningSpace(session, space)
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Throwable) {
                    false
                }
                _uiState.update { it.copy(elearningCourses = it.elearningCourses.afterSubscribing(space, enrolled)) }
                if (!enrolled && openPageOnFailure) _events.send(OnboardingEvent.OpenUrl(space.url))
            }
        }
    }

    private fun ElearningCoursesStepState.afterSubscribing(space: ElearningSpace, enrolled: Boolean) = copy(
        subscribing = subscribing - space.courseId,
        failed = if (enrolled) failed - space.courseId else failed + space.courseId,
        courses = if (!enrolled) courses else courses?.map { course ->
            course.copy(
                spaces = course.spaces.map {
                    if (it.courseId == space.courseId) it.copy(enrolment = ElearningEnrolment.Enrolled, enrolInstanceId = null) else it
                },
            )
        },
    )

    fun dismissError() {
        _uiState.update { it.copy(error = null) }
    }

    /** Repeats whatever failed; errors that need new input just return to their form. */
    fun retryError() {
        val error = _uiState.value.error ?: return
        dismissError()
        when (error) {
            is OnboardingError.Esse3Failed -> connectEsse3()
            is OnboardingError.ElearningFailed -> launchElearningBrowserLogin()
            is OnboardingError.ElearningAccountMismatch -> changeElearningAccount()
            is OnboardingError.AffluencesSendFailed -> sendAffluencesVerification()
            is OnboardingError.AffluencesVerifyFailed,
            OnboardingError.AffluencesLinkNotOpened,
            -> verifyAffluencesLink()
            is OnboardingError.CommitFailed -> finishOnboarding()
            OnboardingError.ElearningBrowserUnavailable,
            is OnboardingError.MensaLoginFailed,
            -> Unit
        }
    }

    fun launchElearningBrowserLogin() {
        if (_uiState.value.elearningState == ServiceConnectionState.Loading) return
        // The browser is still signed in as the accounts already in the app, so adding one starts clean.
        openElearningSignIn(private = _uiState.value.mode == OnboardingMode.AddAccount)
    }

    /** Forgets the Moodle account just signed in and asks for another, in a tab that cannot reuse it. */
    fun changeElearningAccount() {
        if (_uiState.value.elearningState == ServiceConnectionState.Loading) return
        verifiedElearning = null
        elearningCoursesJob?.cancel()
        elearningCoursesJob = null
        elearningYearRetryJobs.values.forEach { it.cancel() }
        elearningYearRetryJobs.clear()
        _uiState.update { it.copy(elearningUsername = null, elearningCourses = ElearningCoursesStepState()) }
        openElearningSignIn(private = true)
    }

    private fun openElearningSignIn(private: Boolean) {
        moodleAuthCallback.clearPending()
        val url = elearningAuthenticator.createBrowserLoginUrl()
        _uiState.update { it.copy(elearningState = ServiceConnectionState.AwaitingAction) }
        _events.trySend(OnboardingEvent.OpenCustomTab(url, private))
    }

    /** The sign-in's redirect, when the browser returns it directly rather than as a deep link. */
    fun onElearningRedirect(uri: String) {
        moodleAuthCallback.deliverCallbackUri(uri)
    }

    fun onElearningBrowserUnavailable() {
        _uiState.update { it.copy(elearningState = ServiceConnectionState.Idle) }
        _uiState.update { it.copy(error = OnboardingError.ElearningBrowserUnavailable) }
    }

    private fun verifyElearningCallback(login: ElearningLogin) {
        viewModelScope.launch {
            _uiState.update { it.copy(elearningState = ServiceConnectionState.Loading) }
            when (val result = verifyElearningSignIn(login.wsToken, login.privateToken)) {
                is ElearningVerificationResult.Success -> {
                    val esse3 = verifiedEsse3?.username
                    val elearning = result.session.learning.lmsUsername
                    if (esse3 != null && !OnboardingUiState.isSameAccount(esse3, elearning)) {
                        _uiState.update {
                            it.copy(
                                elearningState = ServiceConnectionState.Idle,
                                elearningUsername = null,
                                error = OnboardingError.ElearningAccountMismatch(esse3, elearning),
                            )
                        }
                        return@launch
                    }
                    verifiedElearning = result.session
                    // The step stays put to show which account signed in; Continue moves on.
                    _uiState.update {
                        it.copy(
                            elearningState = ServiceConnectionState.Connected,
                            elearningUsername = result.session.learning.lmsUsername,
                        )
                    }
                    // Start fetching the first year's Moodle spaces while the student is still on
                    // the E-Learning confirmation screen so the next step is often ready at once.
                    loadElearningCourses(force = false)
                }

                is ElearningVerificationResult.Failure -> {
                    _uiState.update { it.copy(elearningState = ServiceConnectionState.Idle) }
                    _uiState.update { it.copy(error = OnboardingError.ElearningFailed(result.reason)) }
                }
            }
        }
    }

    fun setAffluencesEmail(value: String) {
        _uiState.update { it.copy(affluencesEmailInput = value) }
    }

    fun useAnotherAffluencesEmail() {
        affluencesSilentCheckJob?.cancel()
        affluencesSilentCheckJob = null
        affluencesRequestUuid = null
        affluencesPendingEmail = null
        _uiState.update {
            it.copy(
                affluencesNoBookingsEmail = null,
                affluencesEditingEmail = true,
                affluencesState = ServiceConnectionState.Idle,
                affluencesPhase = LibraryLoginPhase.EnterEmail,
                affluencesFeedback = null,
            )
        }
    }

    fun clearAffluencesNoBookings() {
        _uiState.update { it.copy(affluencesNoBookingsEmail = null) }
    }

    fun prepareAffluencesModal() {
        _uiState.update { it.copy(affluencesNoBookingsEmail = null) }
        if (_uiState.value.affluencesState == ServiceConnectionState.Connected) {
            // Already linked in this flow: the sheet opens on its success page, no e-mail needed.
            _uiState.update { current ->
                current.copy(
                    affluencesState = ServiceConnectionState.Connected,
                    affluencesPhase = LibraryLoginPhase.AwaitingClick,
                    affluencesFeedback = if (current.currentStep == OnboardingStep.Affluences) {
                        LibraryLoginFeedback.LoggedIn
                    } else {
                        current.affluencesFeedback
                    },
                )
            }
            return
        }
        val email = _uiState.value.effectiveAffluencesEmail
        if (email.isBlank()) return
        if (_uiState.value.affluencesState == ServiceConnectionState.Loading) return
        viewModelScope.launch {
            val pending = runCatching { getLibraryPendingState.pendingValidation(ServiceSlot.Staged) }.getOrNull()
                ?: return@launch
            if (pending.email.equals(email, ignoreCase = true) &&
                _uiState.value.affluencesState == ServiceConnectionState.Idle
            ) {
                affluencesRequestUuid = pending.requestUuid
                affluencesPendingEmail = pending.email
                _uiState.update {
                    it.copy(
                        affluencesState = ServiceConnectionState.AwaitingAction,
                        affluencesPhase = LibraryLoginPhase.AwaitingClick,
                        affluencesFeedback = null,
                    )
                }
            }
        }
    }

    /**
     * Asks Affluences for the sign-in link as the Library step opens, once per address. Most
     * students have never booked, so the step learns up front whether there is anything to link,
     * and those who have booked find the link already in their inbox.
     */
    fun checkAffluencesBookings() {
        val state = _uiState.value
        if (state.currentStep != OnboardingStep.Affluences) return
        if (state.affluencesBookings != AffluencesBookings.Unchecked) return
        if (state.affluencesState != ServiceConnectionState.Idle) return
        val email = state.effectiveAffluencesEmail.trim()
        if (email.isBlank()) return
        _uiState.update { it.copy(affluencesBookings = AffluencesBookings.Checking, affluencesCheckedEmail = email) }
        viewModelScope.launch {
            val bookings = try {
                // Both step buttons wait on the answer, so a slow network falls back to the usual sign-in.
                withTimeout(AFFLUENCES_CHECK_TIMEOUT_MS) {
                    // A link already sent to this address is still good, so it is not sent again.
                    val pending = runCatching { getLibraryPendingState.pendingValidation(ServiceSlot.Staged) }.getOrNull()
                        ?.takeIf { it.email.equals(email, ignoreCase = true) }
                    val uuid = pending?.requestUuid ?: requestLibraryEmailValidation(email, ServiceSlot.Staged)
                    affluencesRequestUuid = uuid
                    affluencesPendingEmail = pending?.email ?: email
                    AffluencesBookings.LinkSent
                }
            } catch (_: TimeoutCancellationException) {
                AffluencesBookings.Unknown
            } catch (e: CancellationException) {
                throw e
            } catch (_: LibraryNoReservationsException) {
                AffluencesBookings.None
            } catch (_: Throwable) {
                AffluencesBookings.Unknown
            }
            _uiState.update { current ->
                val sent = bookings == AffluencesBookings.LinkSent &&
                    current.affluencesState == ServiceConnectionState.Idle
                current.copy(
                    affluencesBookings = bookings,
                    affluencesState = if (sent) ServiceConnectionState.AwaitingAction else current.affluencesState,
                    affluencesPhase = if (sent) LibraryLoginPhase.AwaitingClick else current.affluencesPhase,
                )
            }
        }
    }

    fun sendAffluencesVerification() {
        val email = _uiState.value.effectiveAffluencesEmail.trim()
        if (email.isBlank()) return
        if (_uiState.value.affluencesState == ServiceConnectionState.Loading ||
            _uiState.value.affluencesFeedback == LibraryLoginFeedback.LoggedIn
        ) {
            return
        }
        val previousUuid = affluencesRequestUuid
        _uiState.update {
            it.copy(
                affluencesState = ServiceConnectionState.Loading,
                affluencesPhase = LibraryLoginPhase.Sending,
                affluencesFeedback = null,
                affluencesNoBookingsEmail = null,
            )
        }
        viewModelScope.launch {
            affluencesSilentCheckJob?.cancelAndJoin()
            affluencesSilentCheckJob = null
            if (_uiState.value.affluencesFeedback == LibraryLoginFeedback.LoggedIn) return@launch
            try {
                val uuid = requestLibraryEmailValidation(email, ServiceSlot.Staged)
                affluencesRequestUuid = uuid
                affluencesPendingEmail = email
                _uiState.update {
                    it.copy(
                        affluencesState = ServiceConnectionState.AwaitingAction,
                        affluencesPhase = LibraryLoginPhase.AwaitingClick,
                    )
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: LibraryNoReservationsException) {
                val onAffluencesSheet = _uiState.value.currentStep == OnboardingStep.Affluences
                _uiState.update {
                    it.copy(
                        affluencesState = ServiceConnectionState.Idle,
                        affluencesPhase = LibraryLoginPhase.EnterEmail,
                        affluencesNoBookingsEmail = if (onAffluencesSheet) e.email else null,
                        error = if (onAffluencesSheet) it.error else OnboardingError.AffluencesSendFailed(e),
                    )
                }
            } catch (e: Throwable) {
                _uiState.update {
                    it.copy(
                        affluencesState = if (previousUuid != null) {
                            ServiceConnectionState.AwaitingAction
                        } else {
                            ServiceConnectionState.Idle
                        },
                        affluencesPhase = if (previousUuid != null) {
                            LibraryLoginPhase.AwaitingClick
                        } else {
                            LibraryLoginPhase.EnterEmail
                        },
                    )
                }
                _uiState.update { it.copy(error = OnboardingError.AffluencesSendFailed(e)) }
            }
        }
    }

    fun verifyAffluencesLink() {
        val email = (affluencesPendingEmail ?: _uiState.value.effectiveAffluencesEmail).trim()
        val uuid = affluencesRequestUuid ?: return
        if (email.isBlank()) return
        if (_uiState.value.affluencesState == ServiceConnectionState.Loading ||
            _uiState.value.affluencesFeedback == LibraryLoginFeedback.LoggedIn
        ) {
            return
        }
        _uiState.update {
            it.copy(
                affluencesState = ServiceConnectionState.Loading,
                affluencesPhase = LibraryLoginPhase.Verifying,
                affluencesFeedback = null,
            )
        }
        viewModelScope.launch {
            affluencesSilentCheckJob?.cancelAndJoin()
            affluencesSilentCheckJob = null
            if (_uiState.value.affluencesFeedback == LibraryLoginFeedback.LoggedIn) return@launch
            try {
                val validated = confirmLibraryEmailValidation(email, uuid, ServiceSlot.Staged)
                if (validated) {
                    onAffluencesValidated()
                } else {
                    val onModalStep = _uiState.value.currentStep == OnboardingStep.Affluences
                    _uiState.update {
                        it.copy(
                            affluencesState = ServiceConnectionState.AwaitingAction,
                            affluencesPhase = LibraryLoginPhase.AwaitingClick,
                            affluencesFeedback = if (onModalStep) LibraryLoginFeedback.LinkNotOpened else null,
                        )
                    }
                    if (!onModalStep) {
                        _uiState.update { it.copy(error = OnboardingError.AffluencesLinkNotOpened) }
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                _uiState.update {
                    it.copy(
                        affluencesState = ServiceConnectionState.AwaitingAction,
                        affluencesPhase = LibraryLoginPhase.AwaitingClick,
                    )
                }
                _uiState.update { it.copy(error = OnboardingError.AffluencesVerifyFailed(e)) }
            }
        }
    }

    fun checkAffluencesSilently() {
        val state = _uiState.value
        if (state.currentStep != OnboardingStep.Affluences) return
        if (state.affluencesPhase != LibraryLoginPhase.AwaitingClick) return
        if (state.affluencesFeedback != null) return
        if (affluencesSilentCheckJob?.isActive == true) return
        val email = (affluencesPendingEmail ?: state.effectiveAffluencesEmail).trim()
        val uuid = affluencesRequestUuid ?: return
        if (email.isBlank()) return

        affluencesSilentCheckJob = viewModelScope.launch {
            try {
                val validated = confirmLibraryEmailValidation(email, uuid, ServiceSlot.Staged)
                if (validated) {
                    onAffluencesValidated()
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Throwable) {
                // Silent ON_RESUME poll never flashes errors or spinners.
            } finally {
                affluencesSilentCheckJob = null
            }
        }
    }

    private fun onAffluencesValidated() {
        affluencesRequestUuid = null
        affluencesPendingEmail = null
        _uiState.update { current ->
            val onModalStep = current.currentStep == OnboardingStep.Affluences
            current.copy(
                affluencesState = ServiceConnectionState.Connected,
                affluencesPhase = LibraryLoginPhase.AwaitingClick,
                affluencesFeedback = if (onModalStep) LibraryLoginFeedback.LoggedIn else null,
            )
        }
    }

    fun dismissAffluencesFeedback() {
        val feedback = _uiState.value.affluencesFeedback ?: return
        _uiState.update { current ->
            val cleared = current.copy(affluencesFeedback = null)
            if (feedback == LibraryLoginFeedback.LoggedIn &&
                cleared.currentStep == OnboardingStep.Affluences
            ) {
                advanceStep(cleared)
            } else {
                cleared
            }
        }
    }

    fun skipAffluences() {
        affluencesSilentCheckJob?.cancel()
        affluencesSilentCheckJob = null
        _uiState.update { current ->
            val skipped = current.copy(
                affluencesState = ServiceConnectionState.Skipped,
                affluencesFeedback = null,
                affluencesNoBookingsEmail = null,
                affluencesEditingEmail = false,
            )
            if (skipped.currentStep == OnboardingStep.Affluences) advanceStep(skipped) else skipped
        }
    }

    /**
     * Signs in to Fresh & Natural. [offerSave] is false when the credentials are exactly what the
     * password manager filled, so the step moves on without asking to save them again.
     */
    fun connectMensa(
        email: String = _uiState.value.effectiveMensaEmail,
        password: String = _uiState.value.mensaPassword,
        offerSave: Boolean = true,
    ) {
        val state = _uiState.value
        if (state.mensaState == ServiceConnectionState.Loading ||
            state.mensaAwaitingSave ||
            email.isBlank() ||
            password.isBlank()
        ) {
            return
        }
        viewModelScope.launch {
            _uiState.update {
                it.copy(
                    mensaEmailInput = email,
                    mensaPassword = password,
                    mensaState = ServiceConnectionState.Loading,
                )
            }
            try {
                mensaRepository.login(email.asMensaLoginEmail(), password, ServiceSlot.Staged)
                val temporary = mensaRepository.consumePendingPasswordReset(email.asMensaLoginEmail())
                _uiState.update { current ->
                    if (current.currentStep == OnboardingStep.Mensa && temporary) {
                        // The e-mailed temporary password: offer to replace it before saving anything.
                        current.copy(
                            mensaState = ServiceConnectionState.Connected,
                            mensaTemporaryPassword = true,
                        )
                    } else if (current.currentStep == OnboardingStep.Mensa && offerSave) {
                        // Advance from finishMensaSignIn once the sheet has offered to save the credentials.
                        current.copy(
                            mensaState = ServiceConnectionState.Connected,
                            mensaAwaitingSave = true,
                        )
                    } else if (current.currentStep == OnboardingStep.Mensa) {
                        advanceStep(
                            current.copy(
                                mensaState = ServiceConnectionState.Connected,
                                mensaPassword = "",
                            ),
                        )
                    } else {
                        current.copy(
                            mensaState = ServiceConnectionState.Connected,
                            mensaPassword = "",
                        )
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                _uiState.update { it.copy(mensaState = ServiceConnectionState.Idle) }
                _uiState.update { it.copy(error = OnboardingError.MensaLoginFailed(e)) }
            }
        }
    }

    fun setCoffeecAppPhone(value: String) {
        _uiState.update { it.copy(coffeecAppPhone = value, coffeecAppLoginError = null) }
    }

    fun setCoffeecAppRegion(iso: String) {
        _uiState.update { it.copy(coffeecAppRegion = iso, coffeecAppLoginError = null) }
    }

    fun setCoffeecAppPassword(value: String) {
        _uiState.update { it.copy(coffeecAppPassword = value, coffeecAppLoginError = null) }
    }

    /**
     * Signs in to CoffeecApp into the staging slot, adopted when the account is saved. The sheet
     * then offers to save the credentials before [finishCoffeecAppSignIn] moves the flow on.
     */
    fun connectCoffeecApp() {
        val state = _uiState.value
        if (state.coffeecAppState == ServiceConnectionState.Loading || state.coffeecAppAwaitingSave) return
        val dialCode = DialRegions.byIso(state.coffeecAppRegion)?.dialCode ?: DialRegions.Italy.dialCode
        val phone = normalizeCoffeecAppPhone(state.coffeecAppPhone, dialCode)
        if (phone == null) {
            _uiState.update { it.copy(coffeecAppLoginError = CoffeecAppLoginError.InvalidPhone) }
            return
        }
        if (state.coffeecAppPassword.isBlank()) return
        val password = state.coffeecAppPassword
        viewModelScope.launch {
            _uiState.update {
                it.copy(coffeecAppState = ServiceConnectionState.Loading, coffeecAppLoginError = null)
            }
            try {
                coffeecAppRepository.login(phone, password, ServiceSlot.Staged)
                _uiState.update { current ->
                    current.copy(
                        coffeecAppState = ServiceConnectionState.Connected,
                        coffeecAppAwaitingSave = current.currentStep == OnboardingStep.CoffeecApp,
                        coffeecAppPassword = if (current.currentStep == OnboardingStep.CoffeecApp) password else "",
                    )
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                _uiState.update {
                    it.copy(coffeecAppState = ServiceConnectionState.Idle, coffeecAppLoginError = coffeecAppLoginErrorFor(e))
                }
            }
        }
    }

    val coffeecAppRequiresRecaptcha: Boolean
        get() = coffeecAppRepository.requiresRecaptcha

    /** Creates a CoffeecApp account into the staging slot and advances onboarding via the save prompt. */
    suspend fun signUpCoffeecApp(request: CoffeecAppSignUpRequest): Result<Unit> {
        val state = _uiState.value
        if (state.coffeecAppState == ServiceConnectionState.Loading || state.coffeecAppAwaitingSave) {
            return Result.failure(IllegalStateException("Busy"))
        }
        _uiState.update { it.copy(coffeecAppState = ServiceConnectionState.Loading, coffeecAppLoginError = null) }
        return try {
            coffeecAppRepository.signUp(request, ServiceSlot.Staged)
            _uiState.update { current ->
                current.copy(
                    coffeecAppPhone = request.phone,
                    coffeecAppState = ServiceConnectionState.Connected,
                    coffeecAppAwaitingSave = current.currentStep == OnboardingStep.CoffeecApp,
                    coffeecAppPassword = if (current.currentStep == OnboardingStep.CoffeecApp) request.password else "",
                )
            }
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            _uiState.update { it.copy(coffeecAppState = ServiceConnectionState.Idle) }
            Result.failure(e)
        }
    }

    /** Sends a CoffeecApp password reset via email or SMS. */
    suspend fun resetCoffeecAppPassword(
        phone: String,
        channel: CoffeecAppResetPasswordChannel,
        recaptchaToken: String,
    ): Result<Unit> = try {
        coffeecAppRepository.resetPassword(phone, channel, recaptchaToken)
        Result.success(Unit)
    } catch (e: CancellationException) {
        throw e
    } catch (e: Throwable) {
        Result.failure(e)
    }

    /** Clears the CoffeecApp password and moves on to the tag setup once the save prompt closes. */
    fun finishCoffeecAppSignIn() {
        _uiState.update { current ->
            if (!current.coffeecAppAwaitingSave) return@update current
            val updated = current.copy(coffeecAppAwaitingSave = false, coffeecAppPassword = "")
            if (updated.currentStep == OnboardingStep.CoffeecApp) advanceStep(updated) else updated
        }
    }

    fun skipCoffeecApp() {
        // A sign-in made before going back and skipping must not be adopted behind the user's back.
        viewModelScope.launch { runCatching { coffeecAppRepository.discardStagedSignIn() } }
        _uiState.update { current ->
            val skipped = current.copy(
                coffeecAppState = ServiceConnectionState.Skipped,
                coffeecAppPassword = "",
                coffeecAppLoginError = null,
            )
            if (skipped.currentStep == OnboardingStep.CoffeecApp) advanceStep(skipped) else skipped
        }
    }

    /** Replaces the temporary password with [newPassword], then offers to save the new one. */
    fun changeMensaPassword(newPassword: String) {
        val state = _uiState.value
        if (!state.mensaTemporaryPassword || state.mensaPasswordChanging || newPassword.isBlank()) return
        val temporary = state.mensaPassword
        _uiState.update { it.copy(mensaPasswordChanging = true, mensaPasswordChangeFailed = false) }
        viewModelScope.launch {
            try {
                mensaRepository.changePassword(temporary, newPassword, ServiceSlot.Staged)
                _uiState.update {
                    it.copy(
                        mensaPassword = newPassword,
                        mensaPasswordChanging = false,
                        mensaTemporaryPassword = false,
                        mensaAwaitingSave = true,
                    )
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Throwable) {
                _uiState.update { it.copy(mensaPasswordChanging = false, mensaPasswordChangeFailed = true) }
            }
        }
    }

    /** Keeps the temporary password for now and offers to save it, so the next sign-in fills it. */
    fun keepTemporaryMensaPassword() {
        _uiState.update {
            if (!it.mensaTemporaryPassword) it
            else it.copy(mensaTemporaryPassword = false, mensaPasswordChangeFailed = false, mensaAwaitingSave = true)
        }
    }

    /** Clears the Mensa password and leaves the Mensa step once the save-password prompt closes. */
    fun finishMensaSignIn() {
        _uiState.update { current ->
            if (!current.mensaAwaitingSave) return@update current
            val updated = current.copy(mensaAwaitingSave = false, mensaPassword = "")
            if (updated.currentStep == OnboardingStep.Mensa) advanceStep(updated) else updated
        }
    }

    fun skipMensa() {
        _uiState.update { current ->
            val skipped = current.copy(mensaState = ServiceConnectionState.Skipped)
            if (skipped.currentStep == OnboardingStep.Mensa) advanceStep(skipped) else skipped
        }
    }

    fun enableProtection() {
        _uiState.update {
            it.copy(
                protection = it.protection.copy(lockEnabled = true),
                protectionStage = ProtectionStage.AskTimeout,
                protectionStageForward = true,
            )
        }
    }

    fun skipProtection() {
        _uiState.update { state ->
            val updated = state.copy(
                protection = state.protection.copy(lockEnabled = false, secureScreen = false),
                protectionStage = ProtectionStage.AskLock,
            )
            advanceStep(updated)
        }
    }

    fun selectProtectionTimeout(minutes: Int) {
        _uiState.update {
            it.copy(protection = it.protection.copy(timeoutMinutes = minutes))
        }
    }

    fun confirmProtectionTimeout() {
        _uiState.update {
            it.copy(
                protectionStage = ProtectionStage.AskPrivateScreen,
                protectionStageForward = true,
            )
        }
    }

    fun completeProtection(secureScreen: Boolean) {
        _uiState.update { state ->
            val updated = state.copy(
                protection = state.protection.copy(lockEnabled = true, secureScreen = secureScreen),
            )
            advanceStep(updated)
        }
    }

    fun finishOnboarding() {
        val state = _uiState.value
        if (state.committing || state.completed) return
        val esse3 = verifiedEsse3
        if (esse3 == null) {
            jumpToStep(OnboardingStep.Esse3)
            return
        }
        val elearning = verifiedElearning
        if (elearning == null) {
            jumpToStep(OnboardingStep.Elearning)
            return
        }

        viewModelScope.launch {
            _uiState.update { it.copy(committing = true) }
            try {
                if (state.mode == OnboardingMode.FirstLaunch) {
                    val protection = _uiState.value.protection
                    setLockTimeoutMinutes(protection.timeoutMinutes)
                    setSecureScreenEnabled(protection.lockEnabled && protection.secureScreen)
                    setAppLockEnabled(protection.lockEnabled)
                    // Disarm AppLockManager so returning from the E-Learning Custom Tab never
                    // triggers an immediate lock prompt on entry.
                    unlockApp()
                }
                val picked = _uiState.value
                when (val result = completeSignIn(esse3, elearning)) {
                    is SignInResult.Success -> {
                        // The Library and Fresh & Natural sign-ins made during setup become the account's own.
                        runCatching { libraryRepository.adoptStagedSignIn(result.account.id) }
                        runCatching { mensaRepository.adoptStagedSignIn(result.account.id) }
                        runCatching { coffeecAppRepository.adoptStagedSignIn(result.account.id) }
                        // The courses picked on the way in become each followed career's selection.
                        // Courses that never loaded save nothing: the calendar then works out the default.
                        picked.selections.forEach { (careerId, selection) ->
                            runCatching { saveCourseSelection(result.account.id, careerId, selection) }
                        }
                        runCatching { showFollowedCareers(result.account.id, picked) }
                        picked.sharedCalendars.forEach { staged ->
                            runCatching {
                                manageExternalCalendars.create(
                                    result.account.id,
                                    ExternalCalendarKind.IMPORTED,
                                    staged.definition,
                                    staged.programme,
                                )
                            }
                        }
                        runCatching { releaseStagedCourseSession() }
                        clearStagedState()
                        onboardingProgress.clear()
                        _uiState.update { it.copy(committing = false, completed = true) }
                        _events.send(OnboardingEvent.Completed(result.account))
                    }

                    is SignInResult.Failure -> {
                        _uiState.update { it.copy(committing = false) }
                        _uiState.update { it.copy(error = OnboardingError.CommitFailed(result.reason)) }
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Throwable) {
                _uiState.update { it.copy(committing = false) }
                _uiState.update { it.copy(error = OnboardingError.CommitFailed(SignInFailure.Unknown)) }
            }
        }
    }

    private fun jumpToStep(target: OnboardingStep) {
        _uiState.update { state ->
            val idx = state.steps.indexOf(target)
            if (idx < 0) state else state.copy(stepIndex = idx, navigatingForward = false)
        }
    }

    /**
     * Shows the calendars of each followed career and hides the others': an open career
     * left unticked is hidden, a closed one ticked is shown. Nothing is deleted.
     */
    private suspend fun showFollowedCareers(accountId: AccountId, state: OnboardingUiState) {
        state.careers.forEach { career ->
            val followed = career.id in state.followedCareerIds
            if (followed == career.status.isOpen) return@forEach
            val scope = CalendarScope.Career(career.id)
            calendarSettings.setVisible(accountId, CAREER_SOURCES.map { CalendarId.of(scope, it) }, followed)
        }
    }

    /** Opens the preview of [link], a shared calendar link scanned or pasted on the SharedCalendars step. */
    fun openSharedCalendarLink(link: String) {
        val session = UUID.randomUUID().toString()
        when (val decoded = ExternalCalendarLinkCodec.decode(link.trim())) {
            is CalendarLinkResult.Invalid ->
                _uiState.update { it.copy(sharedCalendarPreview = CalendarImportState(session, link, error = decoded.error)) }
            is CalendarLinkResult.Decoded -> {
                val calendar = decoded.calendar
                _uiState.update { it.copy(sharedCalendarPreview = CalendarImportState(session, link, calendar = calendar, name = calendar.name)) }
                viewModelScope.launch {
                    val programme = try {
                        programmeOffers.programme(calendar.academicYear, calendar.programmeCode)
                    } catch (e: CancellationException) {
                        throw e
                    } catch (_: Exception) {
                        null
                    }
                    _uiState.update { state ->
                        val preview = state.sharedCalendarPreview
                        if (preview?.session != session) state else state.copy(sharedCalendarPreview = preview.copy(programme = programme))
                    }
                }
            }
        }
    }

    fun setSharedCalendarPreviewName(name: String) {
        _uiState.update { state ->
            state.copy(sharedCalendarPreview = state.sharedCalendarPreview?.copy(name = name.take(ExternalCalendarDefinition.NAME_MAX)))
        }
    }

    /** Keeps the shared calendar previewed, to be added with the account. */
    fun addSharedCalendarPreview() {
        _uiState.update { state ->
            val preview = state.sharedCalendarPreview?.takeIf { it.canAdd } ?: return@update state
            val calendar = preview.calendar ?: return@update state
            state.copy(
                sharedCalendars = state.sharedCalendars + StagedSharedCalendar(calendar.copy(name = preview.name.trim()), preview.programme),
                sharedCalendarPreview = null,
            )
        }
    }

    fun dismissSharedCalendarPreview() {
        _uiState.update { it.copy(sharedCalendarPreview = null) }
    }

    fun removeSharedCalendar(index: Int) {
        _uiState.update { state ->
            if (index !in state.sharedCalendars.indices) state
            else state.copy(sharedCalendars = state.sharedCalendars.filterIndexed { i, _ -> i != index })
        }
    }

    private fun clearDownstreamSessions() {
        verifiedElearning = null
        courseJobs.values.forEach { it.cancel() }
        courseJobs.clear()
        courseYearRetryJobs.values.forEach { it.cancel() }
        courseYearRetryJobs.clear()
        elearningCoursesJob?.cancel()
        elearningCoursesJob = null
        elearningYearRetryJobs.values.forEach { it.cancel() }
        elearningYearRetryJobs.clear()
        affluencesSilentCheckJob?.cancel()
        affluencesSilentCheckJob = null
        affluencesRequestUuid = null
        affluencesPendingEmail = null
        moodleAuthCallback.clearPending()
    }

    private fun clearStagedState() {
        verifiedEsse3 = null
        esse3Filled.clear()
        clearDownstreamSessions()
    }

    override fun onCleared() {
        clearStagedState()
    }

    private fun advanceStep(state: OnboardingUiState): OnboardingUiState {
        if (state.stepIndex >= state.steps.lastIndex) return state
        val next = state.copy(
            emailError = false,
            stepIndex = state.stepIndex + 1,
            navigatingForward = true,
        )
        return when (next.currentStep) {
            OnboardingStep.Theme -> next.copy(
                themeStage = ThemeStage.Palette,
                themeStageForward = true,
            )
            OnboardingStep.Courses -> next.copy(
                coursesYearIndex = 0,
                coursesYearForward = true,
            )
            OnboardingStep.ElearningCourses -> next.copy(
                elearningCoursesYearIndex = 0,
                elearningCoursesYearForward = true,
            )
            OnboardingStep.AccountProtection -> next.copy(
                protectionStage = ProtectionStage.AskLock,
                protectionStageForward = true,
            )
            else -> next
        }
    }
}

/** The parts of the onboarding state worth writing to disk; includes the step's email, not secrets. */
private data class OnboardingProgressSnapshot(
    val mode: OnboardingMode,
    val step: OnboardingStep,
    val email: String,
    val completed: Boolean,
)
