package it.attendance100.mybicocca.data.auth

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.filterNotNull
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Bridges Moodle's `mybicocca://token=...` deep-link callback from the Activity into onboarding.
 * The login waits here until the one flow that launched the browser [consume]s it: several
 * onboarding ViewModels can be alive at once (the first-launch one outlives sign-in), and a
 * fan-out channel would hand the callback to whichever collected first.
 */
@Singleton
class MoodleAuthCallback @Inject constructor(
    private val authenticator: ElearningAuthenticator,
) {
    private val pending = MutableStateFlow<ElearningLogin?>(null)
    val results: Flow<ElearningLogin> = pending.filterNotNull()

    fun deliverCallbackUri(callbackUri: String): Boolean {
        pending.value = authenticator.parseCallbackUri(callbackUri) ?: return false
        return true
    }

    /** Takes [login] for the caller; false when another flow already took it. */
    fun consume(login: ElearningLogin): Boolean = pending.compareAndSet(login, null)

    fun clearPending() {
        pending.value = null
    }
}
