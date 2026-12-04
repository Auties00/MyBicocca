package it.attendance100.mybicocca.ui.screen.auth

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.core.observability.Attr
import it.attendance100.mybicocca.core.observability.Journey
import it.attendance100.mybicocca.core.observability.Outcome
import it.attendance100.mybicocca.core.observability.Telemetry
import it.attendance100.mybicocca.domain.model.account.SignInFailure
import it.attendance100.mybicocca.domain.model.account.SignInResult
import it.attendance100.mybicocca.domain.usecase.account.SignInUseCase
import it.attendance100.mybicocca.ui.screen.auth.state.AuthEvent
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * Drives the credential sign-in form shared by the full-screen login and the in-sheet
 * add-account flow.
 *
 * Field values, [inflight] and [credentialsRejected] are separate [StateFlow]s; sign-in
 * outcomes are one-shot [AuthEvent]s on [events]. [submit] drops re-entrant or blank
 * submissions and clears the password on success; [reset] blanks the whole form so a
 * retained instance can be reused by the next host.
 */
@HiltViewModel
class AuthViewModel @Inject constructor(
    private val signIn: SignInUseCase,
) : ViewModel() {

    private val _username = MutableStateFlow("")
    val username: StateFlow<String> = _username.asStateFlow()

    private val _password = MutableStateFlow("")
    val password: StateFlow<String> = _password.asStateFlow()

    private val _inflight = MutableStateFlow(false)
    val inflight: StateFlow<Boolean> = _inflight.asStateFlow()

    private val _credentialsRejected = MutableStateFlow(false)

    /**
     * Persistent field-highlight: the username/password outlines stay red after a rejected
     * login until the user edits a field. The failure message itself is a one-shot snackbar
     * ([AuthEvent.Failed]), not state.
     */
    val credentialsRejected: StateFlow<Boolean> = _credentialsRejected.asStateFlow()

    private val _events = Channel<AuthEvent>(Channel.BUFFERED)
    val events: Flow<AuthEvent> = _events.receiveAsFlow()

    fun setUsername(value: String) {
        _username.value = value
        _credentialsRejected.value = false
    }

    fun setPassword(value: String) {
        _password.value = value
        _credentialsRejected.value = false
    }

    fun submit() {
        if (_inflight.value) return
        if (_username.value.isBlank() || _password.value.isBlank()) return
        viewModelScope.launch {
            _inflight.value = true
            _credentialsRejected.value = false
            val result = timedSignIn(_username.value, _password.value)
            _inflight.value = false
            when (result) {
                is SignInResult.Success -> {
                    _password.value = ""
                    _events.send(AuthEvent.SignedIn(result.account, result.requiresCareerPick))
                }
                is SignInResult.Failure -> {
                    _credentialsRejected.value = result.reason is SignInFailure.BadCredentials
                    _events.send(AuthEvent.Failed(result.reason))
                }
            }
        }
    }

    /**
     * Runs [signIn] as the sign-in journey, and opens the first-content journey that the
     * calendar's first content ends; a failed sign-in ends both with the same outcome.
     */
    private suspend fun timedSignIn(username: String, password: String): SignInResult {
        // A first content still open belongs to an earlier sign-in that never reached the
        // calendar (a career pick left by signing out): it was abandoned, and this one starts now.
        Telemetry.finish(Journey.FIRST_CONTENT, Outcome.CANCELLED)
        Telemetry.begin(Journey.FIRST_CONTENT)
        val span = Telemetry.start(Journey.SIGN_IN)
        val result = try {
            signIn(username, password)
        } catch (cause: Throwable) {
            span.fail(cause)
            Telemetry.finish(Journey.FIRST_CONTENT, Telemetry.outcomeOf(cause))
            throw cause
        }
        when (result) {
            is SignInResult.Success -> {
                span.attribute(Attr.CAREER_PICK, if (result.requiresCareerPick) "yes" else "no")
                span.stop(Outcome.OK)
            }
            is SignInResult.Failure -> {
                val outcome = result.reason.outcome
                span.stop(outcome)
                Telemetry.finish(Journey.FIRST_CONTENT, outcome)
            }
        }
        return result
    }

    fun reset() {
        _username.value = ""
        _password.value = ""
        _credentialsRejected.value = false
    }
}

/** The telemetry outcome of a failed sign-in: what kind of failure it was, without any detail. */
private val SignInFailure.outcome: Outcome
    get() = when (this) {
        SignInFailure.BadCredentials -> Outcome.AUTH
        SignInFailure.NoConnection -> Outcome.OFFLINE
        SignInFailure.AlreadySignedIn -> Outcome.REJECTED
        SignInFailure.Unknown -> Outcome.UNKNOWN
    }
