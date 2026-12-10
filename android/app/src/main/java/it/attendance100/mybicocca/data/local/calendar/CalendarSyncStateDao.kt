package it.attendance100.mybicocca.data.local.calendar

import androidx.room.Dao
import androidx.room.Query
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

/**
 * Access to the calendar's per-(folder, source, period) freshness stamps. Stamps gate TTL checks
 * before a refresh; deleting them forces the next refresh to treat the source as stale.
 */
@Dao
interface CalendarSyncStateDao {

    /** Stamp of one sync unit, or null when the unit has never completed a sync. */
    @Query(
        "SELECT * FROM calendar_sync_state " +
            "WHERE scope = :scope AND source = :source AND year_month = :yearMonth"
    )
    suspend fun getState(scope: String, source: String, yearMonth: String): CalendarSyncStateEntity?

    /** Whether any folder of the account completed a sync of [source] for [yearMonth]. */
    @Query(
        "SELECT EXISTS(SELECT 1 FROM calendar_sync_state " +
            "WHERE account_id = :accountId AND source = :source AND year_month = :yearMonth)"
    )
    fun observeAnyState(accountId: String, source: String, yearMonth: String): Flow<Boolean>

    /** The periods of one source of a folder that completed a sync: for lessons, the months loaded. */
    @Query("SELECT year_month FROM calendar_sync_state WHERE scope = :scope AND source = :source")
    suspend fun getScopesForSource(scope: String, source: String): List<String>

    @Upsert
    suspend fun upsertState(state: CalendarSyncStateEntity)

    /** Drops the stamp of one sync unit, so its next refresh bypasses the TTL. */
    @Query(
        "DELETE FROM calendar_sync_state " +
            "WHERE scope = :scope AND source = :source AND year_month = :yearMonth"
    )
    suspend fun deleteState(scope: String, source: String, yearMonth: String)

    /** Drops every stamp of one source of a folder: its next refresh bypasses the TTL. */
    @Query("DELETE FROM calendar_sync_state WHERE scope = :scope AND source = :source")
    suspend fun deleteStatesForSource(scope: String, source: String)

    /** Drops a folder's stamps, for a folder that is gone. */
    @Query("DELETE FROM calendar_sync_state WHERE scope = :scope")
    suspend fun deleteScope(scope: String)

    /** Wipes an account's stamps; part of full account removal. */
    @Query("DELETE FROM calendar_sync_state WHERE account_id = :accountId")
    suspend fun deleteForAccount(accountId: String)
}
