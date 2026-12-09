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
import it.attendance100.mybicocca.domain.model.mensa.asMensaLoginEmail
import it.attendance100.mybicocca.domain.repository.LibraryNoReservationsException
import it.attendance100.mybicocca.domain.repository.MensaRepository
import it.attendance100.mybicocca.domain.usecase.account.CompleteSignInUseCase
import it.attendance100.mybicocca.domain.usecase.account.VerifyElearningSignInUseCase
import it.attendance100.mybicocca.domain.usecase.account.VerifyEsse3SignInUseCase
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
import javax.inject.Inject
import it.attendance100.mybicocca.domain.repository.CoffeecAppRepository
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

/** How long the Library step waits for Affluences before offering the usual sign-in. */
internal const val AFFLUENCES_CHECK_TIMEOUT_MS = 8_000L

sealed interface OnboardingEvent {
    /** [private] opens the tab without the browser's cookies, so Moodle cannot reuse a signed-in session. */
    data class OpenCustomTab(val url: String, val private: Boolean = false) : OnboardingEvent
    data class Completed(val account: Account, val requiresCareerPick: Boolean) : OnboardingEvent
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
        val from = _uiState.value.currentStep
        _uiState.update { state -> advanceStep(state) }
        finishIfLastStep(from)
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
                    _uiState.update { current ->
                        val connected = current.copy(
                            esse3State = ServiceConnectionState.Connected,
                            esse3AwaitingSave = offerSave,
                            esse3Error = null,
                            esse3CredentialsRejected = false,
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

    /** Clears the CoffeecApp password and moves on to the tag setup once the save prompt closes. */
    fun finishCoffeecAppSignIn() {
        _uiState.update { current ->
            if (!current.coffeecAppAwaitingSave) return@update current
            val updated = current.copy(coffeecAppAwaitingSave = false, coffeecAppPassword = "")
            if (updated.currentStep == OnboardingStep.CoffeecApp) advanceStep(updated) else updated
        }
        finishIfLastStep(OnboardingStep.CoffeecApp)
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
        finishIfLastStep(OnboardingStep.CoffeecApp)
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
                when (val result = completeSignIn(esse3, elearning)) {
                    is SignInResult.Success -> {
                        // The Library and Fresh & Natural sign-ins made during setup become the account's own.
                        runCatching { libraryRepository.adoptStagedSignIn(result.account.id) }
                        runCatching { mensaRepository.adoptStagedSignIn(result.account.id) }
                        runCatching { coffeecAppRepository.adoptStagedSignIn(result.account.id) }
                        clearStagedState()
                        onboardingProgress.clear()
                        _uiState.update { it.copy(committing = false, completed = true) }
                        _events.send(OnboardingEvent.Completed(result.account, result.requiresCareerPick))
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

    private fun clearDownstreamSessions() {
        verifiedElearning = null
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

/** The parts of the onboarding state worth writing to disk; includes the step's email, not secrets. */
private data class OnboardingProgressSnapshot(
    val mode: OnboardingMode,
    val step: OnboardingStep,
    val email: String,
    val completed: Boolean,
)
