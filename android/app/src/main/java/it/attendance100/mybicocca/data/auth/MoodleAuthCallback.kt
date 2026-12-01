package it.attendance100.mybicocca.data.auth

import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.receiveAsFlow
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Bridges Moodle's `mybicocca://token=...` deep-link callback from the Activity into the active
 * onboarding collector. Uses a conflated channel so a callback delivered right before collection
 * starts is preserved rather than dropped, while [clearPending] discards any stale link before
 * starting a fresh login attempt.
 */
@Singleton
class MoodleAuthCallback @Inject constructor(
    private val authenticator: ElearningAuthenticator,
) {
    private val _results = Channel<ElearningLogin>(Channel.CONFLATED)
    val results: Flow<ElearningLogin> = _results.receiveAsFlow()

    fun deliverCallbackUri(callbackUri: String): Boolean {
        val login = authenticator.parseCallbackUri(callbackUri) ?: return false
        return _results.trySend(login).isSuccess
    }

    fun clearPending() {
        while (_results.tryReceive().isSuccess) {
            // Drain any stale callback before launching a new browser login.
        }
    }
}
