package it.attendance100.mybicocca.data.local.credentials

import android.content.SharedPreferences
import androidx.core.content.edit
import dagger.Lazy
import it.attendance100.mybicocca.data.local.settings.ActiveAccountStore
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.ServiceSlot
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/**
 * Names a service's per-account preference keys (`<service>:<owner>:<name>`), the owner being an
 * account id or the staging slot. Values stored before sign-ins were per account move to the
 * first active account read, so an upgrade keeps the link.
 */
internal class PerAccountKeys(
    private val service: String,
    private val names: List<String>,
    private val keptOnAdopt: Set<String> = emptySet(),
    private val prefs: Lazy<SharedPreferences>,
    private val activeAccountStore: ActiveAccountStore,
) {
    private val migration = Mutex()

    @Volatile
    private var migrated = false

    val activeAccountId: Flow<AccountId?>
        get() = activeAccountStore.activeAccountId.distinctUntilChanged()

    /**
     * The slot with the active account named, so that what is written after a request goes to the
     * account it started with. Null for [ServiceSlot.Active] while nobody is signed in: there is no
     * account to keep anything under.
     */
    suspend fun pinned(slot: ServiceSlot): ServiceSlot? = when (slot) {
        ServiceSlot.Staged, is ServiceSlot.Of -> slot
        ServiceSlot.Active -> activeAccountStore.activeAccountId.first()?.let {
            migrateLegacy(it.value)
            ServiceSlot.Of(it)
        }
    }

    /** Whether [slot] is what the screens show now. */
    suspend fun isShown(slot: ServiceSlot): Boolean = when (slot) {
        ServiceSlot.Active -> true
        ServiceSlot.Staged -> false
        is ServiceSlot.Of -> activeAccountStore.activeAccountId.first() == slot.accountId
    }

    /** Null when [pinned] is. */
    suspend fun key(slot: ServiceSlot, name: String): String? = when (val pinned = pinned(slot)) {
        null, ServiceSlot.Active -> null
        ServiceSlot.Staged -> keyOf(STAGED_OWNER, name)
        is ServiceSlot.Of -> keyOf(pinned.accountId.value, name)
    }

    /** The key of [accountId]'s own value, whichever account is active. */
    fun key(accountId: AccountId, name: String): String = keyOf(accountId.value, name)

    /**
     * Moves the staged values under [accountId], replacing what it had. With nothing staged the
     * account keeps its own: a student added again keeps the links they already had. What is in
     * [keptOnAdopt] belongs to the account rather than to the sign-in, so it stays either way.
     */
    suspend fun adoptStaged(accountId: AccountId): Unit = withContext(Dispatchers.IO) {
        val store = prefs.get()
        if (names.none { store.contains(keyOf(STAGED_OWNER, it)) }) return@withContext
        store.edit {
            for (name in names) {
                val staged = store.getString(keyOf(STAGED_OWNER, name), null)
                when {
                    staged != null -> putString(keyOf(accountId.value, name), staged)
                    name !in keptOnAdopt -> remove(keyOf(accountId.value, name))
                }
                remove(keyOf(STAGED_OWNER, name))
            }
        }
    }

    suspend fun clearStaged(): Unit = clearOwner(STAGED_OWNER)

    suspend fun clearAccount(accountId: AccountId): Unit = clearOwner(accountId.value)

    private suspend fun clearOwner(owner: String): Unit = withContext(Dispatchers.IO) {
        prefs.get().edit { names.forEach { remove(keyOf(owner, it)) } }
    }

    private suspend fun migrateLegacy(owner: String) {
        if (migrated) return
        migration.withLock {
            if (migrated) return
            withContext(Dispatchers.IO) {
                val store = prefs.get()
                store.edit {
                    for (name in names) {
                        val legacy = "$service:$name"
                        val value = store.getString(legacy, null) ?: continue
                        if (!store.contains(keyOf(owner, name))) putString(keyOf(owner, name), value)
                        remove(legacy)
                    }
                }
            }
            migrated = true
        }
    }

    private fun keyOf(owner: String, name: String) = "$service:$owner:$name"

    private companion object {
        const val STAGED_OWNER = "staged"
    }
}
