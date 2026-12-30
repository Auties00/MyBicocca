package it.attendance100.mybicocca.data.local.credentials

import android.content.SharedPreferences
import androidx.core.content.edit
import dagger.Lazy
import it.attendance100.mybicocca.data.local.settings.ActiveAccountStore
import it.attendance100.mybicocca.data.coffeecapp.CoffeecAppAuth
import it.attendance100.mybicocca.domain.model.account.AccountId
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withContext
import javax.inject.Inject
import javax.inject.Named
import javax.inject.Singleton
import it.attendance100.mybicocca.domain.model.account.ServiceSlot

/**
 * Each MyBicocca account's CoffeecApp state: phone, OAuth tokens and expiry, account id, linked
 * tag and a cached wallet balance. The tokens grant access to the account's wallet and tag, so
 * they live in the same Keystore-backed encrypted preferences as the university credentials.
 */
@Singleton
class CoffeecAppAccountStore @Inject constructor(
    @Named(CredentialsStore.EncryptedPrefsName) private val prefs: Lazy<SharedPreferences>,
    private val activeAccountStore: ActiveAccountStore,
) {
    /** Top-ups and payments without an answer. */
    internal val unanswered = UnansweredChanges("coffeecapp:unanswered", prefs)

    val activeAccountId: Flow<AccountId?> get() = activeAccountStore.activeAccountId

    data class Snapshot(
        val phone: String?,
        val accessToken: String?,
        val refreshToken: String?,
        val uid: String?,
        val tokenType: String?,
        val expireEpochMillis: Long,
        val tagUidHex: String?,
        val tagAtqaHex: String?,
        val tagSakHex: String?,
        val walletBalanceMilliEuros: Long,
        /** CoffeecApp has ended the link; what else is saved of it is still there. */
        val ended: Boolean = false,
        /** Whose this is, for what is written after a request; null while nobody is signed in. */
        val owner: ServiceSlot.Of? = null,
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
            tagAtqaHex = null,
            tagSakHex = null,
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
            tagAtqaHex = read(NAME_TAG_ATQA),
            tagSakHex = read(NAME_TAG_SAK),
            walletBalanceMilliEuros = read(NAME_WALLET)?.toLongOrNull() ?: 0L,
            ended = read(NAME_ENDED) != null,
            owner = ServiceSlot.Of(AccountId(owner)),
        )
    }

    /**
     * Saves the sign-in under the active account, or for [ServiceSlot.Staged] in the slot an
     * account being set up waits in until [adoptStaged] gives it its id.
     */
    suspend fun saveAuth(
        auth: CoffeecAppAuth,
        phone: String,
        slot: ServiceSlot = ServiceSlot.Active,
    ) = withContext(Dispatchers.IO) {
        val owner = when (slot) {
            is ServiceSlot.Of -> slot.accountId.value
            ServiceSlot.Active -> currentOwner() ?: return@withContext
            ServiceSlot.Staged -> STAGED_OWNER
        }
        prefs.get().edit {
            putString(keyOf(owner, NAME_PHONE), phone)
            putAuth(owner, auth)
            remove(keyOf(owner, NAME_ENDED))
        }
    }

    /**
     * Puts [renewed] in the place of [auth] for [owner], whichever account is active by now. False
     * when [owner] has signed out or linked an account anew meanwhile, and nothing is saved then.
     */
    suspend fun saveRenewed(auth: CoffeecAppAuth, renewed: CoffeecAppAuth, owner: ServiceSlot.Of): Boolean = withContext(Dispatchers.IO) {
        val account = owner.accountId.value
        if (!holds(account, auth)) return@withContext false
        prefs.get().edit { putAuth(account, renewed) }
        true
    }

    private fun SharedPreferences.Editor.putAuth(owner: String, auth: CoffeecAppAuth) {
        putString(keyOf(owner, NAME_ACCESS_TOKEN), auth.accessToken)
        putString(keyOf(owner, NAME_REFRESH_TOKEN), auth.refreshToken)
        putString(keyOf(owner, NAME_UID), auth.uid)
        putString(keyOf(owner, NAME_TOKEN_TYPE), auth.tokenType)
        putString(keyOf(owner, NAME_EXPIRE), auth.expireEpochMillis.toString())
    }

    /** Whether [auth] is still what [owner] signs its requests with. */
    private fun holds(owner: String, auth: CoffeecAppAuth) =
        prefs.get().getString(keyOf(owner, NAME_ACCESS_TOKEN), null) == auth.accessToken

    suspend fun savePhone(phone: String, owner: ServiceSlot.Of) = withContext(Dispatchers.IO) {
        prefs.get().edit { putString(keyOf(owner.accountId.value, NAME_PHONE), phone) }
    }

    suspend fun saveWallet(totalBalanceMilliEuros: Long) = withContext(Dispatchers.IO) {
        val owner = currentOwner() ?: return@withContext
        val key = keyOf(owner, NAME_WALLET)
        prefs.get().edit { putString(key, totalBalanceMilliEuros.toString()) }
    }

    suspend fun saveTag(
        tagUidHex: String?,
        tagAtqaHex: String? = null,
        tagSakHex: String? = null,
    ) = withContext(Dispatchers.IO) {
        val owner = currentOwner() ?: return@withContext
        prefs.get().edit {
            val uidKey = keyOf(owner, NAME_TAG_UID)
            val atqaKey = keyOf(owner, NAME_TAG_ATQA)
            val sakKey = keyOf(owner, NAME_TAG_SAK)
            if (tagUidHex != null) putString(uidKey, tagUidHex) else remove(uidKey)
            // A fob read over NFC carries its ATQA/SAK; a typed UID clears them so stale answers
            // from a previous fob are never emulated for a different one.
            if (tagAtqaHex != null) putString(atqaKey, tagAtqaHex) else remove(atqaKey)
            if (tagSakHex != null) putString(sakKey, tagSakHex) else remove(sakKey)
        }
    }

    /** Drops only the keys of [ended] from [owner], and only if a new sign-in hasn't replaced them meanwhile. */
    suspend fun endLink(ended: CoffeecAppAuth, owner: ServiceSlot.Of) = withContext(Dispatchers.IO) {
        val account = owner.accountId.value
        if (!holds(account, ended)) return@withContext
        prefs.get().edit {
            remove(keyOf(account, NAME_ACCESS_TOKEN))
            remove(keyOf(account, NAME_REFRESH_TOKEN))
            putString(keyOf(account, NAME_ENDED), "1")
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
        unanswered.forgetAccount(accountId)
    }

    /**
     * Moves the staged sign-in under [accountId], replacing what it had. With nothing staged the
     * account keeps its own session.
     */
    suspend fun adoptStaged(accountId: AccountId) = withContext(Dispatchers.IO) {
        val store = prefs.get()
        if (ALL_KEYS.none { store.contains(keyOf(STAGED_OWNER, it)) }) return@withContext
        store.edit {
            for (name in ALL_KEYS) {
                val staged = store.getString(keyOf(STAGED_OWNER, name), null)
                if (staged != null) putString(keyOf(accountId.value, name), staged) else remove(keyOf(accountId.value, name))
                remove(keyOf(STAGED_OWNER, name))
            }
        }
    }

    suspend fun clearStaged() = withContext(Dispatchers.IO) {
        prefs.get().edit { ALL_KEYS.forEach { remove(keyOf(STAGED_OWNER, it)) } }
    }

    /** The MyBicocca account whose CoffeecApp session is active; lets callers fence late writes. */
    suspend fun activeOwnerId(): String? = currentOwner()

    private suspend fun currentOwner(): String? =
        activeAccountStore.activeAccountId.first()?.value

    private fun keyOf(owner: String, name: String): String = "coffeecapp:$owner:$name"

    private companion object {
        const val STAGED_OWNER = "staged"
        const val NAME_PHONE = "phone"
        const val NAME_ACCESS_TOKEN = "access_token"
        const val NAME_REFRESH_TOKEN = "refresh_token"
        const val NAME_UID = "uid"
        const val NAME_TOKEN_TYPE = "token_type"
        const val NAME_EXPIRE = "expire"
        const val NAME_TAG_UID = "tag_uid"
        const val NAME_TAG_ATQA = "tag_atqa"
        const val NAME_TAG_SAK = "tag_sak"
        const val NAME_WALLET = "wallet_balance"
        const val NAME_ENDED = "ended"
        val ALL_KEYS = listOf(
            NAME_PHONE,
            NAME_ACCESS_TOKEN,
            NAME_REFRESH_TOKEN,
            NAME_UID,
            NAME_TOKEN_TYPE,
            NAME_EXPIRE,
            NAME_TAG_UID,
            NAME_TAG_ATQA,
            NAME_TAG_SAK,
            NAME_WALLET,
            NAME_ENDED,
        )
    }
}
