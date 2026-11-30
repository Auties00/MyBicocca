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
                _uiState.update { it.copy(elearningState = ServiceConnectionState.Connected) }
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

    fun setEmail(value: String) {
        _uiState.update { it.copy(emailInput = value, emailError = false) }
    }

    fun appendCampusDomain() {
        _uiState.update { state ->
            val local = state.emailInput.trim().substringBefore('@')
            if (local.isEmpty()) state
            else state.copy(
                emailInput = "$local@${OnboardingUiState.CAMPUS_DOMAIN}",
                emailError = false,
            )
        }
    }

    fun setProtectionEnabled(enabled: Boolean) {
        _uiState.update {
            it.copy(protection = it.protection.copy(lockEnabled = enabled))
        }
    }

    fun setProtectionTimeout(minutes: Int) {
        _uiState.update {
            it.copy(protection = it.protection.copy(timeoutMinutes = minutes))
        }
    }

    fun setSecureScreen(enabled: Boolean) {
        _uiState.update {
            it.copy(protection = it.protection.copy(secureScreen = enabled))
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
            val current = state.currentStep
            if (current == OnboardingStep.AccountSetup && !state.isEmailValid) {
                return@update state.copy(emailError = true)
            }
            if (state.stepIndex >= state.steps.lastIndex) return@update state
            val normalized = if (current == OnboardingStep.AccountSetup) state.normalizedEmail else state.emailInput
            state.copy(
                emailInput = normalized,
                emailError = false,
                stepIndex = state.stepIndex + 1,
                navigatingForward = true,
            )
        }
    }

    fun previousStep() {
        _uiState.update { state ->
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
            _uiState.update { it.copy(esse3State = ServiceConnectionState.Connected, esse3Password = "") }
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
            _uiState.update { it.copy(affluencesState = ServiceConnectionState.Connected) }
        }
    }

    fun skipAffluences() {
        _uiState.update { it.copy(affluencesState = ServiceConnectionState.Skipped) }
        if (_uiState.value.currentStep == OnboardingStep.Affluences) {
            nextStep()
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
            _uiState.update { it.copy(mensaState = ServiceConnectionState.Connected, mensaPassword = "") }
        }
    }

    fun skipMensa() {
        _uiState.update { it.copy(mensaState = ServiceConnectionState.Skipped) }
        if (_uiState.value.currentStep == OnboardingStep.Mensa) {
            nextStep()
        }
    }

    fun finishOnboarding() {
        _events.trySend(OnboardingEvent.Completed)
    }

    private companion object {
        const val UI_CONNECT_PREVIEW_DELAY_MS = 450L
    }
}
