package it.attendance100.mybicocca.data.auth

import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class MoodleAuthCallback @Inject constructor(
    private val authenticator: ElearningAuthenticator,
) {
    private val _results = MutableSharedFlow<ElearningLogin>(extraBufferCapacity = 1)
    val results: SharedFlow<ElearningLogin> = _results.asSharedFlow()

    fun deliverCallbackUri(callbackUri: String): Boolean {
        val login = authenticator.parseCallbackUri(callbackUri) ?: return false
        return _results.tryEmit(login)
    }
}
