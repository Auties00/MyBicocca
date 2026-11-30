package it.attendance100.mybicocca.ui.screen.onboarding

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.data.auth.ElearningAuthenticator
import it.attendance100.mybicocca.data.auth.MoodleAuthCallback
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

sealed interface OnboardingEvent {
    data class OpenCustomTab(val url: String) : OnboardingEvent
    data object Completed : OnboardingEvent
}

@HiltViewModel
class OnboardingViewModel @Inject constructor(
    private val elearningAuthenticator: ElearningAuthenticator,
    private val moodleAuthCallback: MoodleAuthCallback,
) : ViewModel() {

    private val _uiState = MutableStateFlow(OnboardingUiState())
    val uiState: StateFlow<OnboardingUiState> = _uiState.asStateFlow()

    private val _events = Channel<OnboardingEvent>(Channel.BUFFERED)
    val events: Flow<OnboardingEvent> = _events.receiveAsFlow()

    init {
        viewModelScope.launch {
            moodleAuthCallback.results.collect {
                _uiState.update { state ->
                    val connected = state.copy(elearningState = ServiceConnectionState.Connected)
                    if (connected.currentStep == OnboardingStep.Elearning && connected.stepIndex < connected.steps.lastIndex) {
                        connected.copy(
                            stepIndex = connected.stepIndex + 1,
                            navigatingForward = true,
                        )
                    } else {
                        connected
                    }
                }
            }
        }
    }

    fun configure(mode: OnboardingMode) {
        if (_uiState.value.mode == mode && _uiState.value.stepIndex == 0) return
        _uiState.value = OnboardingUiState(mode = mode)
    }

    fun reset(mode: OnboardingMode = _uiState.value.mode) {
        _uiState.value = OnboardingUiState(mode = mode)
    }

    fun setFirstNameSource(source: ProfileFieldSource) {
        _uiState.update {
            it.copy(profileCard = it.profileCard.copy(firstNameSource = source))
        }
    }

    fun setCustomFirstName(value: String) {
        _uiState.update {
            it.copy(
                profileCard = it.profileCard.copy(
                    firstNameSource = ProfileFieldSource.Custom,
                    customFirstName = value,
                ),
            )
        }
    }

    fun setLastNameSource(source: ProfileFieldSource) {
        _uiState.update {
            it.copy(profileCard = it.profileCard.copy(lastNameSource = source))
        }
    }

    fun setCustomLastName(value: String) {
        _uiState.update {
            it.copy(
                profileCard = it.profileCard.copy(
                    lastNameSource = ProfileFieldSource.Custom,
                    customLastName = value,
                ),
            )
        }
    }

    fun setPhotoSource(source: ProfileFieldSource) {
        _uiState.update {
            it.copy(profileCard = it.profileCard.copy(photoSource = source))
        }
    }

    fun setCustomPhotoUri(uri: String?) {
        _uiState.update { state ->
            val updated = if (uri != null) {
                state.profileCard.copy(
                    photoSource = ProfileFieldSource.Custom,
                    customPhotoUri = uri,
                )
            } else {
                state.profileCard.copy(
                    photoSource = if (state.profileCard.customPhotoUri != null) {
                        ProfileFieldSource.Custom
                    } else {
                        ProfileFieldSource.Esse3
                    },
                )
            }
            state.copy(profileCard = updated)
        }
    }

    fun setAccountSetupStage(stage: AccountSetupStage) {
        _uiState.update { state ->
            if (state.currentStep != OnboardingStep.AccountSetup) return@update state
            if (stage == AccountSetupStage.Back && !state.profileCard.isFrontValid) return@update state
            state.copy(accountSetupStage = stage, emailError = false)
        }
    }

    fun setEmail(value: String) {
        _uiState.update { it.copy(emailInput = value, emailError = false) }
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

    fun setEsse3Password(value: String) {
        _uiState.update { it.copy(esse3Password = value) }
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
                OnboardingStep.AccountSetup -> when (state.accountSetupStage) {
                    AccountSetupStage.Front -> {
                        if (!state.profileCard.isFrontValid) state
                        else state.copy(accountSetupStage = AccountSetupStage.Back)
                    }
                    AccountSetupStage.Back -> {
                        if (!state.isEmailValid) {
                            state.copy(emailError = true)
                        } else {
                            advanceIntoNextStep(state)
                        }
                    }
                }
                else -> advanceIntoNextStep(state)
            }
        }
    }

    fun previousStep() {
        _uiState.update { state ->
            if (state.currentStep == OnboardingStep.AccountSetup &&
                state.accountSetupStage == AccountSetupStage.Back
            ) {
                return@update state.copy(
                    accountSetupStage = AccountSetupStage.Front,
                    emailError = false,
                )
            }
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
        viewModelScope.launch {
            _uiState.update { it.copy(esse3State = ServiceConnectionState.Loading) }
            delay(UI_CONNECT_PREVIEW_DELAY_MS)
            _uiState.update { current ->
                val connected = current.copy(
                    esse3State = ServiceConnectionState.Connected,
                    esse3Password = "",
                )
                if (connected.currentStep == OnboardingStep.Esse3) advanceStep(connected) else connected
            }
        }
    }

    fun launchElearningBrowserLogin() {
        val url = elearningAuthenticator.createBrowserLoginUrl()
        _uiState.update { it.copy(elearningState = ServiceConnectionState.AwaitingAction) }
        _events.trySend(OnboardingEvent.OpenCustomTab(url))
    }

    fun sendAffluencesVerification() {
        if (_uiState.value.affluencesState == ServiceConnectionState.Loading) return
        viewModelScope.launch {
            _uiState.update { it.copy(affluencesState = ServiceConnectionState.Loading) }
            delay(UI_CONNECT_PREVIEW_DELAY_MS)
            _uiState.update { it.copy(affluencesState = ServiceConnectionState.AwaitingAction) }
        }
    }

    fun verifyAffluencesLink() {
        if (_uiState.value.affluencesState == ServiceConnectionState.Loading) return
        viewModelScope.launch {
            _uiState.update { it.copy(affluencesState = ServiceConnectionState.Loading) }
            delay(UI_CONNECT_PREVIEW_DELAY_MS)
            _uiState.update { current ->
                val connected = current.copy(affluencesState = ServiceConnectionState.Connected)
                if (connected.currentStep == OnboardingStep.Affluences) advanceStep(connected) else connected
            }
        }
    }

    fun skipAffluences() {
        _uiState.update { current ->
            val skipped = current.copy(affluencesState = ServiceConnectionState.Skipped)
            if (skipped.currentStep == OnboardingStep.Affluences) advanceStep(skipped) else skipped
        }
    }

    fun connectMensa() {
        val state = _uiState.value
        if (state.mensaState == ServiceConnectionState.Loading ||
            state.effectiveMensaEmail.isBlank() ||
            state.mensaPassword.isBlank()
        ) return
        viewModelScope.launch {
            _uiState.update { it.copy(mensaState = ServiceConnectionState.Loading) }
            delay(UI_CONNECT_PREVIEW_DELAY_MS)
            _uiState.update { current ->
                val connected = current.copy(
                    mensaState = ServiceConnectionState.Connected,
                    mensaPassword = "",
                )
                if (connected.currentStep == OnboardingStep.Mensa) advanceStep(connected) else connected
            }
        }
    }

    fun skipMensa() {
        _uiState.update { current ->
            val skipped = current.copy(mensaState = ServiceConnectionState.Skipped)
            if (skipped.currentStep == OnboardingStep.Mensa) advanceStep(skipped) else skipped
        }
    }

    fun finishOnboarding() {
        _events.trySend(OnboardingEvent.Completed)
    }

    private fun advanceIntoNextStep(state: OnboardingUiState): OnboardingUiState {
        val next = advanceStep(state)
        return when (next.currentStep) {
            OnboardingStep.AccountSetup -> next.copy(accountSetupStage = AccountSetupStage.Front)
            OnboardingStep.AccountProtection -> next.copy(
                protectionStage = ProtectionStage.AskLock,
                protectionStageForward = true,
            )
            else -> next
        }
    }

    private fun advanceStep(state: OnboardingUiState): OnboardingUiState {
        if (state.stepIndex >= state.steps.lastIndex) return state
        return state.copy(
            emailError = false,
            stepIndex = state.stepIndex + 1,
            navigatingForward = true,
        )
    }

    private companion object {
        const val UI_CONNECT_PREVIEW_DELAY_MS = 450L
    }
}
