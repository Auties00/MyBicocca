package it.attendance100.mybicocca.data.local.credentials

import android.content.SharedPreferences
import androidx.core.content.edit
import dagger.Lazy
import it.attendance100.mybicocca.domain.model.account.AccountId
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import javax.inject.Inject
import javax.inject.Named
import javax.inject.Singleton

/**
 * Stores each account's university credentials in [KeystoreEncryptedSharedPreferences]
 * (Android Keystore AES-256-GCM), keyed by account id, so expired sessions can be re-established
 * silently.
 *
 * The preferences are injected lazily so Android Keystore access and file open are deferred off
 * the cold-start main thread to the first credential access on Dispatchers.IO; credentials never
 * gate the first screen, which resolves the active account from DataStore and Room.
 */
@Singleton
class CredentialsStore @Inject constructor(
    @Named(EncryptedPrefsName) private val prefs: Lazy<SharedPreferences>,
) {

    suspend fun save(accountId: AccountId, credentials: AccountCredentials): Unit =
        withContext(Dispatchers.IO) {
            prefs.get().edit {
                putString(usernameKey(accountId), credentials.username)
                putString(passwordKey(accountId), credentials.password)
            }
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
        }
    }

    private fun usernameKey(id: AccountId) = "creds:${id.value}:username"
    private fun passwordKey(id: AccountId) = "creds:${id.value}:password"

    companion object {
        const val EncryptedPrefsName = "encrypted_prefs"
    }
}
