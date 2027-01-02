package it.attendance100.mybicocca.data.local.credentials

import android.content.SharedPreferences
import androidx.core.content.edit
import dagger.Lazy
import it.attendance100.mybicocca.domain.model.account.AccountId
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.withContext
import javax.inject.Inject
import javax.inject.Named
import javax.inject.Singleton

/**
 * Stores each account's university credentials in [KeystoreEncryptedSharedPreferences]
 * (Android Keystore AES-256-GCM), keyed by account id, so expired sessions can be re-established
 * silently. Beside each password it keeps how often Esse3 has refused it.
 *
 * The preferences are injected lazily so Android Keystore access and file open are deferred off
 * the cold-start main thread to the first credential access on Dispatchers.IO; credentials never
 * gate the first screen, which resolves the active account from DataStore and Room.
 */
@Singleton
class CredentialsStore @Inject constructor(
    @Named(EncryptedPrefsName) private val prefs: Lazy<SharedPreferences>,
) {

    private val _changes = MutableStateFlow(0)

    /** Moves on whenever a password or its refusals are saved; signing out needs no notice. */
    val changes: StateFlow<Int> = _changes.asStateFlow()

    /** How often in a row Esse3 has refused the saved password; [FINAL_REFUSALS] is the last time. */
    suspend fun refusals(accountId: AccountId): Int = withContext(Dispatchers.IO) {
        prefs.get().getString(refusalsKey(accountId), null)?.toIntOrNull() ?: 0
    }

    /**
     * Notes the refusals of [credentials], unless another password has been saved since. Written
     * at once, so that a restart of the app doesn't start counting anew.
     */
    suspend fun setRefusals(accountId: AccountId, credentials: AccountCredentials, count: Int): Unit =
        withContext(Dispatchers.IO) {
            if (read(accountId) != credentials) return@withContext
            prefs.get().edit(commit = true) {
                if (count == 0) remove(refusalsKey(accountId)) else putString(refusalsKey(accountId), count.toString())
            }
            _changes.update { it + 1 }
        }

    suspend fun save(accountId: AccountId, credentials: AccountCredentials): Unit =
        withContext(Dispatchers.IO) {
            prefs.get().edit {
                putString(usernameKey(accountId), credentials.username)
                putString(passwordKey(accountId), credentials.password)
                remove(refusalsKey(accountId))
            }
            _changes.update { it + 1 }
        }

    suspend fun read(accountId: AccountId): AccountCredentials? = withContext(Dispatchers.IO) {
        val store = prefs.get()
        val username = store.getString(usernameKey(accountId), null) ?: return@withContext null
        val password = store.getString(passwordKey(accountId), null) ?: return@withContext null
        AccountCredentials(username, password)
    }

    suspend fun delete(accountId: AccountId): Unit = withContext(Dispatchers.IO) {
        prefs.get().edit {
            remove(usernameKey(accountId))
            remove(passwordKey(accountId))
            remove(refusalsKey(accountId))
        }
    }

    private fun usernameKey(id: AccountId) = "creds:${id.value}:username"
    private fun passwordKey(id: AccountId) = "creds:${id.value}:password"
    private fun refusalsKey(id: AccountId) = "creds:${id.value}:refusals"

    companion object {
        const val EncryptedPrefsName = "encrypted_prefs"

        /** After this many refusals the password is not sent again until the student types one. */
        const val FINAL_REFUSALS = 2
    }
}
