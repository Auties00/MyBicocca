package it.attendance100.mybicocca.ui.screen.onboarding

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.data.auth.ElearningAuthenticator
import it.attendance100.mybicocca.data.auth.ElearningLogin
import it.attendance100.mybicocca.data.auth.MoodleAuthCallback
import it.attendance100.mybicocca.data.local.settings.NotificationSettingsStore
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
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.EventSource
import it.attendance100.mybicocca.domain.model.calendar.FolderDefinition
import it.attendance100.mybicocca.domain.model.calendar.FolderKind
import it.attendance100.mybicocca.domain.model.calendar.FolderLinkCodec
import it.attendance100.mybicocca.domain.model.calendar.FolderLinkResult
import it.attendance100.mybicocca.domain.repository.ProgrammeOfferRepository
import it.attendance100.mybicocca.domain.usecase.calendar.ManageCalendarFoldersUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.UpdateCalendarSettingsUseCase
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.folderImport.FolderImportState
import it.attendance100.mybicocca.domain.model.courseselection.CourseCatalog
import it.attendance100.mybicocca.domain.model.courseselection.CourseSearchResult
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelection
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelectionDraft
import it.attendance100.mybicocca.domain.model.courseselection.CourseSession
import it.attendance100.mybicocca.domain.model.courseselection.ElearningEnrolment
import it.attendance100.mybicocca.domain.model.courseselection.ElearningSpace
import it.attendance100.mybicocca.domain.model.courseselection.OfferedCourse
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
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout
import java.util.UUID
import javax.inject.Inject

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

/** The sources of a career's calendar folder, which following it shows or hides. */
private val CAREER_SOURCES = listOf(EventSource.LESSON, EventSource.EXAM, EventSource.DEADLINE)

/** How long the Library step waits for Affluences before offering the usual sign-in. */
internal const val AFFLUENCES_CHECK_TIMEOUT_MS = 8_000L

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
    private val setAppLockEnabled: SetAppLockEnabledUseCase,
    private val setLockTimeoutMinutes: SetLockTimeoutUseCase,
    private val setSecureScreenEnabled: SetSecureScreenUseCase,
    private val unlockApp: UnlockAppUseCase,
    private val notificationPermissions: NotificationPermissions,
    private val notificationSettings: NotificationSettingsStore,
    private val getCourseCatalog: GetCourseCatalogUseCase,
    private val getCourseElearningSpaces: GetCourseElearningSpacesUseCase,
    private val subscribeToElearningSpace: SubscribeToElearningSpaceUseCase,
    private val saveCourseSelection: SaveCourseSelectionUseCase,
    private val releaseStagedCourseSession: ReleaseStagedCourseSessionUseCase,
    private val programmeOffers: ProgrammeOfferRepository,
    private val manageFolders: ManageCalendarFoldersUseCase,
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
    private var elearningCoursesJob: Job? = null

    init {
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
            runCatching { releaseStagedCourseSession() }
        }
        _uiState.value = freshState(mode)
    }

    private fun freshState(mode: OnboardingMode) = OnboardingUiState(
        mode = mode,
        askNotifications = notificationPermissions.needsPermissionRequest(),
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
        val from = _uiState.value.currentStep
        _uiState.update { state -> advanceStep(state) }
        onStepEntered()
        finishIfLastStep(from)
    }

    /** Starts what the step just reached shows: both course steps read the network. */
    private fun onStepEntered() {
        when (_uiState.value.currentStep) {
            OnboardingStep.Courses -> loadCoursesInView()
            OnboardingStep.ElearningCourses -> loadElearningCourses(force = false)
            else -> Unit
        }
    }

    /** Leaving the last step saves the account: adding one has no closing page of its own. */
    private fun finishIfLastStep(step: OnboardingStep) {
        val state = _uiState.value
        if (state.mode == OnboardingMode.AddAccount && state.currentStep == step && state.stepIndex == state.steps.lastIndex) {
            finishOnboarding()
        }
    }

    fun previousStep() {
        _uiState.update { state ->
            if (state.hasInFlightWork) return@update state
            if (state.currentStep == OnboardingStep.AccountProtection) {
                when (state.protectionStage) {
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
            }
            if (state.stepIndex <= 0) state
            else state.copy(stepIndex = state.stepIndex - 1, navigatingForward = false)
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
        _uiState.update { it.copy(coursesCareerId = careerId) }
        loadCourses(careerId, force = false)
    }

    /** The sign-in the course steps read as: verified here, saved only when onboarding ends. */
    private fun courseSession(): CourseSession.Staged? =
        verifiedEsse3?.let { CourseSession.Staged(it, verifiedElearning) }

    private fun OnboardingUiState.withCourses(careerId: CareerId, change: (CoursesStepState) -> CoursesStepState) =
        copy(courses = courses + (careerId to change(courses[careerId] ?: CoursesStepState(careerId = careerId))))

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
     * to the next followed career.
     */
    private fun loadCourses(careerId: CareerId, force: Boolean) {
        val state = _uiState.value
        val session = courseSession() ?: return
        val career = state.careers.firstOrNull { it.id == careerId } ?: return
        val current = state.courses[careerId]
        if (!force && current != null && (current.loading || current.catalog != null)) return
        courseJobs.remove(careerId)?.cancel()
        _uiState.update { it.copy(courses = it.courses + (careerId to CoursesStepState(careerId = careerId, loading = true))) }
        courseJobs[careerId] = viewModelScope.launch {
            try {
                // The plan alone is quick to read: its courses are listed while their editions load.
                val outline = try {
                    getCourseCatalog.outline(session, career, force)
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Throwable) {
                    null
                }
                if (outline != null) {
                    _uiState.update { latest ->
                        if (latest.courses[careerId]?.catalog != null) latest
                        else latest.withCourses(careerId) { it.copy(catalog = outline) }
                    }
                }
                val catalog = getCourseCatalog(session, career, force)
                val draft = CourseSelectionDraft.defaultOf(catalog)
                // The timetables of the courses still to pass say which splits have lessons. They
                // are slower than Esse3, so the list is usable while they load.
                val splits = catalog.splitsToLoad(draft.checked)
                _uiState.update { latest ->
                    latest.withCourses(careerId) {
                        it.copy(loading = false, error = null, catalog = catalog.awaitingSplits(splits), draft = draft)
                    }
                }
                if (splits.isNotEmpty()) readCourseSplits(session, career, catalog, splits, untouched = draft)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                _uiState.update { latest ->
                    latest.withCourses(careerId) { it.copy(loading = false, error = e, catalog = it.catalog?.takeIf { c -> !c.outline }) }
                }
            }
            courseJobs.remove(careerId)
            loadNextCourses()
        }
    }

    fun retryCourses() {
        _uiState.value.coursesCareerId?.let { loadCourses(it, force = true) }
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
            if (listed == null || listed.outline) latest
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
        val catalog = state.courses[career.id]?.catalog?.takeIf { it.needsSplits(activityCode) } ?: return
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
        val catalog = state.courses[career.id]?.catalog?.takeIf { !it.outline } ?: return
        val added = getCourseCatalog.add(session, career, catalog, course).find(course.activityCode) ?: return
        _uiState.update { latest ->
            val listed = latest.courses[career.id]?.catalog
            if (listed == null || listed.outline) latest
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
     * Finds the e-learning spaces of the courses picked in every followed career, unless they are
     * known for these very selections. With no course picked there is nothing to look for.
     */
    private fun loadElearningCourses(force: Boolean) {
        val state = _uiState.value
        val session = courseSession()?.takeIf { it.elearning != null } ?: return
        val selections = state.selections
        val current = state.elearningCourses
        if (!force && current.selections == selections && (current.loading || current.courses != null)) return
        elearningCoursesJob?.cancel()
        if (selections.values.all { it.courses.isEmpty() }) {
            _uiState.update { it.copy(elearningCourses = ElearningCoursesStepState(selections = selections, courses = emptyList())) }
            return
        }
        _uiState.update { it.copy(elearningCourses = ElearningCoursesStepState(selections = selections, loading = true)) }
        elearningCoursesJob = viewModelScope.launch {
            try {
                val courses = state.followedCareers.flatMap { career ->
                    val selection = selections[career.id]?.takeIf { it.courses.isNotEmpty() } ?: return@flatMap emptyList()
                    getCourseElearningSpaces(session, career, selection)
                }.distinctBy { it.activityCode }
                _uiState.update { latest ->
                    if (latest.elearningCourses.selections != selections) latest
                    else latest.copy(elearningCourses = latest.elearningCourses.copy(loading = false, error = null, courses = courses))
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                _uiState.update { latest ->
                    if (latest.elearningCourses.selections != selections) latest
                    else latest.copy(elearningCourses = latest.elearningCourses.copy(loading = false, error = e))
                }
            }
        }
    }

    fun retryElearningCourses() = loadElearningCourses(force = true)

    /** Subscribes to one space; when Moodle wants a key or refuses, its page opens in the browser. */
    fun subscribeToSpace(space: ElearningSpace) = subscribe(listOf(space), openPageOnFailure = true)

    /**
     * Subscribes to every open space of the student's own split. A space that cannot be
     * subscribed to stays open in the list, to be opened one at a time.
     */
    fun subscribeToAllSpaces() = subscribe(_uiState.value.elearningCourses.subscribable, openPageOnFailure = false)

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
        _uiState.update { it.copy(elearningUsername = null) }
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
        if (feedback == LibraryLoginFeedback.LoggedIn) finishIfLastStep(OnboardingStep.Affluences)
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
        finishIfLastStep(OnboardingStep.Affluences)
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
        finishIfLastStep(OnboardingStep.Mensa)
    }

    fun skipMensa() {
        _uiState.update { current ->
            val skipped = current.copy(mensaState = ServiceConnectionState.Skipped)
            if (skipped.currentStep == OnboardingStep.Mensa) advanceStep(skipped) else skipped
        }
        finishIfLastStep(OnboardingStep.Mensa)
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
                        // The courses picked on the way in become each followed career's selection.
                        // Courses that never loaded save nothing: the calendar then works out the default.
                        picked.selections.forEach { (careerId, selection) ->
                            runCatching { saveCourseSelection(result.account.id, careerId, selection) }
                        }
                        runCatching { showFollowedCareers(result.account.id, picked) }
                        picked.friendFolders.forEach { folder ->
                            runCatching { manageFolders.create(result.account.id, FolderKind.IMPORTED, folder.definition, folder.programme) }
                        }
                        runCatching { releaseStagedCourseSession() }
                        clearStagedState()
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
     * Shows the calendar folder of each followed career and hides the others': an open career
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

    /** Opens the preview of [link], a folder link scanned or pasted on the Folders step. */
    fun openFolderLink(link: String) {
        val session = UUID.randomUUID().toString()
        when (val decoded = FolderLinkCodec.decode(link.trim())) {
            is FolderLinkResult.Invalid ->
                _uiState.update { it.copy(folderPreview = FolderImportState(session, link, error = decoded.error)) }
            is FolderLinkResult.Decoded -> {
                val folder = decoded.folder
                _uiState.update { it.copy(folderPreview = FolderImportState(session, link, folder = folder, name = folder.name)) }
                viewModelScope.launch {
                    val programme = try {
                        programmeOffers.programme(folder.academicYear, folder.programmeCode)
                    } catch (e: CancellationException) {
                        throw e
                    } catch (_: Exception) {
                        null
                    }
                    _uiState.update { state ->
                        val preview = state.folderPreview
                        if (preview?.session != session) state else state.copy(folderPreview = preview.copy(programme = programme))
                    }
                }
            }
        }
    }

    fun setFolderPreviewName(name: String) {
        _uiState.update { state ->
            state.copy(folderPreview = state.folderPreview?.copy(name = name.take(FolderDefinition.NAME_MAX)))
        }
    }

    /** Keeps the folder previewed, to be added with the account. */
    fun addFolderPreview() {
        _uiState.update { state ->
            val preview = state.folderPreview?.takeIf { it.canAdd } ?: return@update state
            val folder = preview.folder ?: return@update state
            state.copy(
                friendFolders = state.friendFolders + FriendFolder(folder.copy(name = preview.name.trim()), preview.programme),
                folderPreview = null,
            )
        }
    }

    fun dismissFolderPreview() {
        _uiState.update { it.copy(folderPreview = null) }
    }

    fun removeFriendFolder(index: Int) {
        _uiState.update { state ->
            if (index !in state.friendFolders.indices) state
            else state.copy(friendFolders = state.friendFolders.filterIndexed { i, _ -> i != index })
        }
    }

    private fun clearDownstreamSessions() {
        verifiedElearning = null
        courseJobs.values.forEach { it.cancel() }
        courseJobs.clear()
        elearningCoursesJob?.cancel()
        elearningCoursesJob = null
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
        return if (next.currentStep == OnboardingStep.AccountProtection) {
            next.copy(
                protectionStage = ProtectionStage.AskLock,
                protectionStageForward = true,
            )
        } else {
            next
        }
    }
}
