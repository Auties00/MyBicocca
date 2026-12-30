package it.attendance100.mybicocca.ui.screen.account.signin

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.data.auth.ElearningAuthenticator
import it.attendance100.mybicocca.data.auth.ElearningLogin
import it.attendance100.mybicocca.data.auth.MoodleAuthCallback
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.AccountService
import it.attendance100.mybicocca.domain.model.account.EndedAccess
import it.attendance100.mybicocca.domain.model.account.SignInAgainResult
import it.attendance100.mybicocca.domain.model.account.SignInFailure
import it.attendance100.mybicocca.domain.usecase.account.ObserveAccountsUseCase
import it.attendance100.mybicocca.domain.usecase.account.ObserveEndedAccessUseCase
import it.attendance100.mybicocca.domain.usecase.account.SignInAgainUseCase
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** Why the last attempt in the window didn't work. */
sealed interface SignInAgainError {
    data class Failed(val service: AccountService, val reason: SignInFailure) : SignInAgainError
    data class OtherAccount(val account: String, val signedInAs: String) : SignInAgainError
    data object NoBrowser : SignInAgainError
}

/**
 * The window "Accedi di nuovo" and the bar that stays after putting it off.
 *
 * @property steps How many services the window started with; two make it a "step 1 of 2".
 */
data class SignInAgainUiState(
    val accountId: AccountId? = null,
    val username: String = "",
    val ended: EndedAccess? = null,
    val steps: Int = 0,
    val putOff: Set<AccountService> = emptySet(),
    val password: String = "",
    val busy: Boolean = false,
    val error: SignInAgainError? = null,
) {
    /** Esse3 first: it is a password, while E-Learning leaves for the browser. */
    val service: AccountService?
        get() = ended?.services?.minOrNull()
    val step: Int
        get() = steps - (ended?.services?.size ?: 0) + 1
    val windowOpen: Boolean
        get() = ended != null && !putOff.containsAll(ended.services)
    val barShown: Boolean
        get() = ended != null && !windowOpen
}

/** Lets the student sign in again to the services of the active account that no longer accept it. */
@HiltViewModel
class SignInAgainViewModel @Inject constructor(
    private val observeAccounts: ObserveAccountsUseCase,
    observeEndedAccess: ObserveEndedAccessUseCase,
    private val signInAgain: SignInAgainUseCase,
    private val elearningAuthenticator: ElearningAuthenticator,
    private val moodleAuthCallback: MoodleAuthCallback,
) : ViewModel() {

    private val _state = MutableStateFlow(SignInAgainUiState())
    val state: StateFlow<SignInAgainUiState> = _state.asStateFlow()

    private val _signIns = MutableStateFlow<Map<AccountService, Int>>(emptyMap())

    /** Counts the sign-ins that worked, so that the open page knows when to load again. */
    val signIns: StateFlow<Map<AccountService, Int>> = _signIns.asStateFlow()

    /** Opens the E-Learning sign-in in the browser. */
    data class OpenBrowser(val url: String, val private: Boolean)

    private val _browser = Channel<OpenBrowser>(Channel.BUFFERED)
    val browser: Flow<OpenBrowser> = _browser.receiveAsFlow()

    private var awaitingBrowser = false

    init {
        viewModelScope.launch {
            observeEndedAccess().collect { show(it?.first, it?.second) }
        }
        viewModelScope.launch {
            moodleAuthCallback.results.collect { login ->
                if (awaitingBrowser && moodleAuthCallback.consume(login)) signInToElearning(login)
            }
        }
    }

    private fun show(account: Account?, ended: EndedAccess?) = _state.update { current ->
        when {
            account == null || ended == null -> SignInAgainUiState()
            account.id != current.accountId -> SignInAgainUiState(
                accountId = account.id,
                username = account.username,
                ended = ended,
                steps = ended.services.size,
            )

            else -> current.copy(ended = ended, steps = maxOf(current.steps, ended.services.size))
        }
    }

    fun setPassword(value: String) = _state.update { it.copy(password = value, error = null) }

    /** "Più tardi": the window goes, the bar stays. */
    fun putOff() {
        awaitingBrowser = false
        _state.update { it.copy(putOff = it.ended?.services.orEmpty(), password = "", error = null) }
    }

    /** From the bar back to the window. */
    fun reopen() = _state.update { it.copy(putOff = emptySet(), steps = it.ended?.services?.size ?: 0) }

    fun signIn() {
        val state = _state.value
        val accountId = state.accountId ?: return
        if (state.busy) return
        when (state.service) {
            AccountService.ESSE3 -> attempt(accountId, AccountService.ESSE3) { signInAgain.toEsse3(accountId, state.password) }
            AccountService.ELEARNING -> openBrowser(private = false)
            null -> Unit
        }
    }

    /** @param private Asks for the account anew; a browser still signed in as another one can't. */
    private fun openBrowser(private: Boolean) {
        viewModelScope.launch {
            moodleAuthCallback.clearPending()
            awaitingBrowser = true
            val otherAccount = _state.value.error is SignInAgainError.OtherAccount
            _state.update { it.copy(error = null) }
            _browser.send(
                OpenBrowser(
                    url = elearningAuthenticator.createBrowserLoginUrl(),
                    private = private || otherAccount || observeAccounts().first().size > 1,
                ),
            )
        }
    }

    fun onBrowserRedirect(uri: String) {
        moodleAuthCallback.deliverCallbackUri(uri)
    }

    fun onNoBrowser() {
        awaitingBrowser = false
        _state.update { it.copy(error = SignInAgainError.NoBrowser) }
    }

    private fun signInToElearning(login: ElearningLogin) {
        val accountId = _state.value.accountId ?: return
        awaitingBrowser = false
        attempt(accountId, AccountService.ELEARNING) { signInAgain.toElearning(accountId, login.wsToken, login.privateToken) }
    }

    private fun attempt(accountId: AccountId, service: AccountService, signIn: suspend () -> SignInAgainResult) {
        if (_state.value.busy) return
        _state.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            val error = try {
                when (val result = signIn()) {
                    SignInAgainResult.Done -> {
                        _signIns.update { it + (service to (it[service] ?: 0) + 1) }
                        null
                    }
                    is SignInAgainResult.Failed -> SignInAgainError.Failed(service, result.reason)
                    is SignInAgainResult.OtherAccount ->
                        if (service == AccountService.ESSE3) SignInAgainError.Failed(service, SignInFailure.Unknown)
                        else SignInAgainError.OtherAccount(result.account, result.signedInAs)
                }
            } catch (cause: CancellationException) {
                throw cause
            } catch (_: Exception) {
                SignInAgainError.Failed(service, SignInFailure.Unknown)
            }
            _state.update {
                if (it.accountId != accountId) it
                else it.copy(busy = false, error = error, password = if (error == null) "" else it.password)
            }
        }
    }
}
