package it.attendance100.mybicocca.data.auth

import android.content.SharedPreferences
import androidx.core.content.edit
import dagger.Lazy
import it.attendance100.mybicocca.data.local.credentials.CredentialsStore
import it.attendance100.mybicocca.domain.model.account.AccountId
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import javax.inject.Inject
import javax.inject.Named
import javax.inject.Singleton

@Singleton
class SessionCache @Inject constructor(
    @Named(CredentialsStore.EncryptedPrefsName) private val prefs: Lazy<SharedPreferences>,
) {

    private val mutex = Mutex()
    private val tokens = mutableMapOf<AccountId, SessionTokens>()
    private val _changes = MutableStateFlow(0)

    /** Moves on whenever tokens are saved; signing out needs no notice. */
    val changes: StateFlow<Int> = _changes.asStateFlow()

    suspend fun read(accountId: AccountId): SessionTokens = mutex.withLock { loadLocked(accountId) }

    suspend fun update(
        accountId: AccountId,
        transform: SessionTokens.() -> SessionTokens,
    ): SessionTokens = mutex.withLock {
        val updated = loadLocked(accountId).transform()
        tokens[accountId] = updated
        withContext(Dispatchers.IO) {
            prefs.get().edit {
                writeString(wsTokenKey(accountId), updated.wsToken)
                writeString(elearningPrivateTokenKey(accountId), updated.elearningPrivateToken)
                writeString(moodleSessionCookieKey(accountId), updated.moodleSessionCookie)
                writeString(jwtKey(accountId), updated.jwt)
                writeString(elearningEndedKey(accountId), "1".takeIf { updated.elearningEnded })
            }
        }
        _changes.update { it + 1 }
        updated
    }

    suspend fun delete(accountId: AccountId): Unit = mutex.withLock {
        tokens.remove(accountId)
        withContext(Dispatchers.IO) {
            prefs.get().edit {
                remove(wsTokenKey(accountId))
                remove(elearningPrivateTokenKey(accountId))
                remove(moodleSessionCookieKey(accountId))
                remove(jwtKey(accountId))
                remove(elearningEndedKey(accountId))
                remove(legacyEsse3WebCookiesKey(accountId))
            }
        }
    }

    private suspend fun loadLocked(accountId: AccountId): SessionTokens {
        tokens[accountId]?.let { return it }
        val loaded = withContext(Dispatchers.IO) {
            val store = prefs.get()
            SessionTokens(
                wsToken = store.getString(wsTokenKey(accountId), null),
                elearningPrivateToken = store.getString(elearningPrivateTokenKey(accountId), null),
                moodleSessionCookie = store.getString(moodleSessionCookieKey(accountId), null),
                jwt = store.getString(jwtKey(accountId), null),
                elearningEnded = store.getString(elearningEndedKey(accountId), null) != null,
            )
        }
        tokens[accountId] = loaded
        return loaded
    }

    private fun SharedPreferences.Editor.writeString(key: String, value: String?) {
        if (value == null) remove(key) else putString(key, value)
    }

    private fun wsTokenKey(id: AccountId) = "session:${id.value}:wsToken"
    private fun elearningPrivateTokenKey(id: AccountId) = "session:${id.value}:elearningPrivateToken"
    private fun moodleSessionCookieKey(id: AccountId) = "session:${id.value}:moodleSessionCookie"
    private fun jwtKey(id: AccountId) = "session:${id.value}:jwt"
    private fun elearningEndedKey(id: AccountId) = "session:${id.value}:elearningEnded"
    private fun legacyEsse3WebCookiesKey(id: AccountId) = "session:${id.value}:esse3LegacyCookies"
}
