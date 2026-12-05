package it.attendance100.mybicocca.ui.navigation

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.connectivity.ObserveConnectivityUseCase
import it.attendance100.mybicocca.ui.navigation.route.RootPhase
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject

private const val HANDOFF_HOLD_TIMEOUT_MS = 10_000L

/**
 * Resolves the app's top-level journey for [AppRoot]: whether to show login or the main shell,
 * plus the app-wide connectivity flag. Both exposed streams are derived state; [onSignedIn] is the
 * action the auth flow reports into.
 */
@HiltViewModel
class RootViewModel @Inject constructor(
    observeActiveAccount: ObserveActiveAccountUseCase,
    observeConnectivity: ObserveConnectivityUseCase,
) : ViewModel() {

    /**
     * True while onboarding plays its hand-off. The account is saved at the start of it, and
     * without this hold the new active account would switch to the app before the animation ends.
     */
    private val _holdingForHandoff = MutableStateFlow(false)
    private var handoffTimeout: Job? = null

    /** Drives the app-wide connectivity band in [AppRoot] and the LocalIsOnline gate for action buttons. */
    val isOnline: StateFlow<Boolean> = observeConnectivity()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), true)

    /**
     * The resolved session phase. [RootPhase.Loading] is only the initial value before the active
     * account first emits: the visible splash is driven by the Activity, not by a timed loading
     * phase, so there is no artificial minimum hold — the app resolves and reveals as soon as it can.
     */
    val phase: StateFlow<RootPhase> = combine(
        observeActiveAccount(),
        _holdingForHandoff,
    ) { active, holding ->
        if (active == null || holding) RootPhase.Authenticating else RootPhase.SignedIn(active)
    }.stateIn(viewModelScope, SharingStarted.Eagerly, RootPhase.Loading)

    /** Records a completed sign-in, ending the hand-off hold. */
    fun onSignedIn() {
        releaseHandoffHold()
    }

    /** Keeps the login phase up while onboarding animates into the app; see [onSignedIn]. */
    fun holdForOnboardingHandoff() {
        _holdingForHandoff.value = true
        handoffTimeout?.cancel()
        // A hand-off that never reports back must not leave a signed-in user stuck on onboarding.
        handoffTimeout = viewModelScope.launch {
            delay(HANDOFF_HOLD_TIMEOUT_MS)
            _holdingForHandoff.value = false
        }
    }

    fun releaseHandoffHold() {
        handoffTimeout?.cancel()
        handoffTimeout = null
        _holdingForHandoff.value = false
    }
}
