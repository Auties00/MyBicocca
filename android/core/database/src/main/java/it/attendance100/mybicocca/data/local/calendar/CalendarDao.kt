package it.attendance100.mybicocca.data.local.calendar

import androidx.room.Dao
import androidx.room.Query
import androidx.room.Transaction
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

/**
 * Access to the materialized calendar rows. Reads take ISO-8601 date strings (compared
 * lexicographically) and order results chronologically. Writes happen per folder and source, via
 * the splice-replace transactions, so syncing one feed never disturbs the rows of another.
 */
@Dao
interface CalendarDao {

    /** Hot stream of an account's rows, every folder's, with date in the inclusive range. */
    @Query(
        "SELECT * FROM calendar_events " +
            "WHERE account_id = :accountId AND date BETWEEN :startIso AND :endIso " +
            "ORDER BY date, start_time"
    )
    fun observeInRange(accountId: String, startIso: String, endIso: String): Flow<List<CalendarEventEntity>>

    @Query("SELECT * FROM calendar_events WHERE scope = :scope AND source = :source AND date BETWEEN :startIso AND :endIso")
    suspend fun getSourceInRange(scope: String, source: String, startIso: String, endIso: String): List<CalendarEventEntity>

    @Upsert
    suspend fun upsertAll(rows: List<CalendarEventEntity>)

    /** Clears one source's rows of one folder inside a date range. */
    @Query(
        "DELETE FROM calendar_events " +
            "WHERE scope = :scope AND source = :source AND date BETWEEN :startIso AND :endIso"
    )
    suspend fun deleteBySourceAndRange(scope: String, source: String, startIso: String, endIso: String)

    /** Clears every row of one source of one folder. */
    @Query("DELETE FROM calendar_events WHERE scope = :scope AND source = :source")
    suspend fun deleteBySource(scope: String, source: String)

    /** Clears a folder's rows, for a folder that is gone. */
    @Query("DELETE FROM calendar_events WHERE scope = :scope")
    suspend fun deleteScope(scope: String)

    /** Wipes an account's rows; part of full account removal. */
    @Query("DELETE FROM calendar_events WHERE account_id = :accountId")
    suspend fun deleteForAccount(accountId: String)

    /**
     * Atomically swaps one source's rows of a folder within a date range: the unit of sync for
     * month-scoped sources such as lessons.
     */
    @Transaction
    suspend fun replaceSource(
        scope: String,
        source: String,
        startIso: String,
        endIso: String,
        rows: List<CalendarEventEntity>,
    ) {
        deleteBySourceAndRange(scope, source, startIso, endIso)
        if (rows.isNotEmpty()) upsertAll(rows)
    }

    /** Replaces one source of a folder whole, for sources read whole (bookings, exam dates). */
    @Transaction
    suspend fun replaceSourceAll(
        scope: String,
        source: String,
        rows: List<CalendarEventEntity>,
    ) {
        deleteBySource(scope, source)
        if (rows.isNotEmpty()) upsertAll(rows)
    }
}
