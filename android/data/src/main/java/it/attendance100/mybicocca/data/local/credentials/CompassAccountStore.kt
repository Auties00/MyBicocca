package it.attendance100.mybicocca.data.local.credentials

import android.content.SharedPreferences
import androidx.core.content.edit
import dagger.Lazy
import it.attendance100.mybicocca.data.local.settings.ActiveAccountStore
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.ServiceSlot
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.withContext
import javax.inject.Inject
import javax.inject.Named
import javax.inject.Singleton

/**
 * Stores each account's Fresh & Natural / RistoCloud state: the e-mail, the persistent Bearer
 * token returned by `POST /api/auth/v1/basic/verify`, and cached profile display fields (full name
 * and user badge/barcode). Because the Bearer token grants access to wallet balance and takeaway
 * bookings, everything lives in the encrypted preferences shared with [CredentialsStore].
 */
@Singleton
class CompassAccountStore @Inject constructor(
    @Named(CredentialsStore.EncryptedPrefsName) private val prefs: Lazy<SharedPreferences>,
    activeAccountStore: ActiveAccountStore,
) {
    private val keys = PerAccountKeys(
        service = "compass",
        names = listOf(NAME_EMAIL, NAME_AUTH_TOKEN, NAME_USER_NAME, NAME_BARCODE),
        prefs = prefs,
        activeAccountStore = activeAccountStore,
    )

    val activeAccountId: Flow<AccountId?> get() = keys.activeAccountId

    suspend fun adoptStaged(accountId: AccountId) = keys.adoptStaged(accountId)

    suspend fun clearStaged() = keys.clearStaged()

    suspend fun clearAccount(accountId: AccountId) = keys.clearAccount(accountId)

    suspend fun email(slot: ServiceSlot = ServiceSlot.Active): String? = read(slot, NAME_EMAIL)

    suspend fun authToken(slot: ServiceSlot = ServiceSlot.Active): String? = read(slot, NAME_AUTH_TOKEN)

    suspend fun userName(slot: ServiceSlot = ServiceSlot.Active): String? = read(slot, NAME_USER_NAME)

    suspend fun barcode(slot: ServiceSlot = ServiceSlot.Active): String? = read(slot, NAME_BARCODE)

    suspend fun setSession(
        email: String,
        authToken: String,
        userName: String? = null,
        barcode: String? = null,
        slot: ServiceSlot = ServiceSlot.Active,
    ) {
        edit(slot) { key ->
            putString(key(NAME_EMAIL), email)
            putString(key(NAME_AUTH_TOKEN), authToken)
            if (userName != null) putString(key(NAME_USER_NAME), userName) else remove(key(NAME_USER_NAME))
            if (barcode != null) putString(key(NAME_BARCODE), barcode) else remove(key(NAME_BARCODE))
        }
    }

    suspend fun updateProfile(userName: String?, barcode: String?) {
        edit(ServiceSlot.Active) { key ->
            if (userName != null) putString(key(NAME_USER_NAME), userName)
            if (barcode != null) putString(key(NAME_BARCODE), barcode)
        }
    }

    suspend fun updateEmail(email: String) {
        edit(ServiceSlot.Active) { key -> putString(key(NAME_EMAIL), email) }
    }

    suspend fun clearSession(slot: ServiceSlot = ServiceSlot.Active) {
        edit(slot) { key ->
            remove(key(NAME_EMAIL))
            remove(key(NAME_AUTH_TOKEN))
            remove(key(NAME_USER_NAME))
            remove(key(NAME_BARCODE))
        }
    }

    private suspend fun read(slot: ServiceSlot, name: String): String? {
        val key = keys.key(slot, name) ?: return null
        return withContext(Dispatchers.IO) { prefs.get().getString(key, null) }
    }

    private suspend fun edit(slot: ServiceSlot, block: SharedPreferences.Editor.(key: (String) -> String) -> Unit) {
        val resolved = NAMES.associateWith { keys.key(slot, it) ?: return }
        withContext(Dispatchers.IO) {
            prefs.get().edit { block { resolved.getValue(it) } }
        }
    }

    private companion object {
        const val NAME_EMAIL = "email"
        const val NAME_AUTH_TOKEN = "auth_token"
        const val NAME_USER_NAME = "user_name"
        const val NAME_BARCODE = "barcode"
        val NAMES = listOf(NAME_EMAIL, NAME_AUTH_TOKEN, NAME_USER_NAME, NAME_BARCODE)
    }
}
