package it.attendance100.mybicocca.data.local.credentials

import android.content.SharedPreferences
import androidx.core.content.edit
import dagger.Lazy
import it.attendance100.mybicocca.data.local.settings.ActiveAccountStore
import it.attendance100.mybicocca.data.remote.coffeecapp.CoffeecAppAuth
import it.attendance100.mybicocca.domain.model.account.AccountId
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withContext
import javax.inject.Inject
import javax.inject.Named
import javax.inject.Singleton

/**
 * Each MyBicocca account's Coffee cApp state: phone, OAuth tokens and expiry, account id, linked
 * tag and a cached wallet balance. The tokens grant access to the account's wallet and tag, so
 * they live in the same Keystore-backed encrypted preferences as the university credentials.
 */
@Singleton
class CoffeecAppAccountStore @Inject constructor(
    @Named(CredentialsStore.EncryptedPrefsName) private val prefs: Lazy<SharedPreferences>,
    private val activeAccountStore: ActiveAccountStore,
) {
    val activeAccountId: Flow<AccountId?> get() = activeAccountStore.activeAccountId

    data class Snapshot(
        val phone: String?,
        val accessToken: String?,
        val refreshToken: String?,
        val uid: String?,
        val tokenType: String?,
        val expireEpochMillis: Long,
        val tagUidHex: String?,
        val walletBalanceMilliEuros: Long,
    ) {
        fun toAuth(): CoffeecAppAuth? {
            val token = accessToken?.takeIf { it.isNotBlank() } ?: return null
            val accountUid = uid?.takeIf { it.isNotBlank() } ?: return null
            return CoffeecAppAuth(
                accessToken = token,
                refreshToken = refreshToken,
                uid = accountUid,
                tokenType = tokenType,
                expireEpochMillis = expireEpochMillis,
            )
        }
    }

    suspend fun snapshot(): Snapshot = withContext(Dispatchers.IO) {
        val owner = currentOwner() ?: return@withContext Snapshot(
            phone = null,
            accessToken = null,
            refreshToken = null,
            uid = null,
            tokenType = null,
            expireEpochMillis = 0L,
            tagUidHex = null,
            walletBalanceMilliEuros = 0L,
        )
        val store = prefs.get()
        fun read(name: String): String? = store.getString(keyOf(owner, name), null)
        Snapshot(
            phone = read(NAME_PHONE),
            accessToken = read(NAME_ACCESS_TOKEN),
            refreshToken = read(NAME_REFRESH_TOKEN),
            uid = read(NAME_UID),
            tokenType = read(NAME_TOKEN_TYPE),
            expireEpochMillis = read(NAME_EXPIRE)?.toLongOrNull() ?: 0L,
            tagUidHex = read(NAME_TAG_UID),
            walletBalanceMilliEuros = read(NAME_WALLET)?.toLongOrNull() ?: 0L,
        )
    }

    suspend fun saveAuth(auth: CoffeecAppAuth, phone: String) = withContext(Dispatchers.IO) {
        val owner = currentOwner() ?: return@withContext
        prefs.get().edit {
            putString(keyOf(owner, NAME_PHONE), phone)
            putString(keyOf(owner, NAME_ACCESS_TOKEN), auth.accessToken)
            putString(keyOf(owner, NAME_REFRESH_TOKEN), auth.refreshToken)
            putString(keyOf(owner, NAME_UID), auth.uid)
            putString(keyOf(owner, NAME_TOKEN_TYPE), auth.tokenType)
            putString(keyOf(owner, NAME_EXPIRE), auth.expireEpochMillis.toString())
        }
    }

    suspend fun saveWallet(totalBalanceMilliEuros: Long) = withContext(Dispatchers.IO) {
        val owner = currentOwner() ?: return@withContext
        val key = keyOf(owner, NAME_WALLET)
        prefs.get().edit { putString(key, totalBalanceMilliEuros.toString()) }
    }

    suspend fun saveTag(tagUidHex: String?) = withContext(Dispatchers.IO) {
        val owner = currentOwner() ?: return@withContext
        val key = keyOf(owner, NAME_TAG_UID)
        prefs.get().edit {
            if (tagUidHex != null) putString(key, tagUidHex) else remove(key)
        }
    }

    suspend fun clearSession() = withContext(Dispatchers.IO) {
        val owner = currentOwner() ?: return@withContext
        prefs.get().edit {
            ALL_KEYS.forEach { remove(keyOf(owner, it)) }
        }
    }

    suspend fun clearAccount(accountId: AccountId) = withContext(Dispatchers.IO) {
        prefs.get().edit {
            ALL_KEYS.forEach { remove(keyOf(accountId.value, it)) }
        }
    }

    /** The MyBicocca account whose Coffee cApp session is active; lets callers fence late writes. */
    suspend fun activeOwnerId(): String? = currentOwner()

    private suspend fun currentOwner(): String? =
        activeAccountStore.activeAccountId.first()?.value

    private fun keyOf(owner: String, name: String): String = "coffeecapp:$owner:$name"

    private companion object {
        const val NAME_PHONE = "phone"
        const val NAME_ACCESS_TOKEN = "access_token"
        const val NAME_REFRESH_TOKEN = "refresh_token"
        const val NAME_UID = "uid"
        const val NAME_TOKEN_TYPE = "token_type"
        const val NAME_EXPIRE = "expire"
        const val NAME_TAG_UID = "tag_uid"
        const val NAME_WALLET = "wallet_balance"
        val ALL_KEYS = listOf(
            NAME_PHONE,
            NAME_ACCESS_TOKEN,
            NAME_REFRESH_TOKEN,
            NAME_UID,
            NAME_TOKEN_TYPE,
            NAME_EXPIRE,
            NAME_TAG_UID,
            NAME_WALLET,
        )
    }
}
