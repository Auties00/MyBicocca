package it.attendance100.mybicocca.data.local.calendar.external

import androidx.room.Dao
import androidx.room.Query
import androidx.room.Transaction
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

/** The student's external calendars and what they changed about each source and group, per account. */
@Dao
interface ExternalCalendarDao {

    @Query("SELECT * FROM calendar_folders WHERE account_id = :accountId ORDER BY sort_order, created_at")
    fun observeCalendars(accountId: String): Flow<List<ExternalCalendarEntity>>

    @Query("SELECT * FROM calendar_folders WHERE account_id = :accountId ORDER BY sort_order, created_at")
    suspend fun calendars(accountId: String): List<ExternalCalendarEntity>

    @Query("SELECT * FROM calendar_folders WHERE account_id = :accountId AND id = :id")
    suspend fun calendar(accountId: String, id: String): ExternalCalendarEntity?

    @Upsert
    suspend fun upsertCalendar(calendar: ExternalCalendarEntity)

    @Query("DELETE FROM calendar_folders WHERE account_id = :accountId AND id = :id")
    suspend fun deleteCalendarRow(accountId: String, id: String)

    @Query("SELECT * FROM calendar_settings WHERE account_id = :accountId")
    fun observeSettings(accountId: String): Flow<List<CalendarSettingsEntity>>

    @Query("SELECT * FROM calendar_settings WHERE account_id = :accountId")
    suspend fun settings(accountId: String): List<CalendarSettingsEntity>

    @Upsert
    suspend fun upsertSettings(rows: List<CalendarSettingsEntity>)

    /** Drops the settings of an external calendar and of its sources: `folder:<id>` and `folder:<id>/...`. */
    @Query("DELETE FROM calendar_settings WHERE account_id = :accountId AND (key = :scopeKey OR key LIKE :scopeKey || '/%')")
    suspend fun deleteSettingsOf(accountId: String, scopeKey: String)

    @Query("DELETE FROM calendar_folders WHERE account_id = :accountId")
    suspend fun deleteCalendarsOf(accountId: String)

    @Query("DELETE FROM calendar_settings WHERE account_id = :accountId")
    suspend fun deleteAllSettingsOf(accountId: String)

    /** Wipes an account's external calendars and settings; part of full account removal. */
    @Transaction
    suspend fun deleteForAccount(accountId: String) {
        deleteCalendarsOf(accountId)
        deleteAllSettingsOf(accountId)
    }

    /** Removes an external calendar with what was set about it. */
    @Transaction
    suspend fun deleteCalendar(accountId: String, id: String, scopeKey: String) {
        deleteCalendarRow(accountId, id)
        deleteSettingsOf(accountId, scopeKey)
    }
}
