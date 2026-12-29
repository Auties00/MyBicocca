package it.attendance100.mybicocca.data.repository

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.longPreferencesKey
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.data.local.settings.ActiveAccountStore
import it.attendance100.mybicocca.data.network.leavesSavedData
import it.attendance100.mybicocca.data.network.refusesSignIn
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.sync.SavedData
import it.attendance100.mybicocca.domain.model.sync.SavedDataShown
import it.attendance100.mybicocca.domain.repository.SavedDataRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import java.time.Instant
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Remembers when each kind of Esse3 data was last read, and which kinds are shown from the phone
 * because the last read failed. The rows themselves stay with their own repositories.
 */
@Singleton
class SavedDataRepositoryImpl @Inject constructor(
    private val dataStore: DataStore<Preferences>,
    private val activeAccountStore: ActiveAccountStore,
) : SavedDataRepository {

    private data class Shown(val account: AccountId, val kind: SavedData, val career: CareerId)

    private val shown = MutableStateFlow<Map<Shown, SavedDataShown>>(emptyMap())

    override fun observeShown(): Flow<Map<SavedData, SavedDataShown>> =
        combine(shown, activeAccountStore.activeAccountId) { shown, active ->
            shown.entries.filter { it.key.account == active }.groupBy({ it.key.kind }, { it.value })
                .mapValues { it.value.minWith(compareBy(nullsFirst()) { one -> one.readAt }) }
        }

    /** Esse3 has just answered. */
    suspend fun noteRead(kind: SavedData, careerId: CareerId) {
        val account = activeAccountStore.activeAccountId.first() ?: return
        dataStore.edit { it[key(account, kind, careerId)] = Instant.now(AppClock.clock).toEpochMilli() }
        shown.update { it - Shown(account, kind, careerId) }
    }

    /** What was [saved], or rethrows [cause] when it is an answer of its own or nothing was. */
    suspend fun <T> showInstead(kind: SavedData, careerId: CareerId, cause: Exception, saved: suspend () -> List<T>): List<T> {
        if (!cause.leavesSavedData()) throw cause
        val rows = saved()
        val account = activeAccountStore.activeAccountId.first()
        val readAt = account?.let { dataStore.data.first()[key(it, kind, careerId)] }?.let(Instant::ofEpochMilli)
        // Without a time they were saved by a version of the app that didn't note it.
        if (account != null && (readAt != null || rows.isNotEmpty())) {
            shown.update { it + (Shown(account, kind, careerId) to SavedDataShown(readAt, noAnswer = !cause.refusesSignIn())) }
        }
        return rows.ifEmpty { throw cause }
    }

    suspend fun clearAccount(accountId: AccountId) {
        dataStore.edit { prefs -> prefs.asMap().keys.filter { it.name.startsWith(prefix(accountId)) }.forEach { prefs.remove(it) } }
        shown.update { all -> all.filterKeys { it.account != accountId } }
    }

    private fun prefix(account: AccountId) = "saved_data_read_at/${account.value}/"

    private fun key(account: AccountId, kind: SavedData, careerId: CareerId) =
        longPreferencesKey("${prefix(account)}${kind.name}/${careerId.value}")
}
