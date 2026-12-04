package it.attendance100.mybicocca.data.local.calendar.user

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Transaction
import androidx.room.Update
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

/** A one-off whose days overlap the range, or a series that started by its end and runs into it. */
private const val IN_RANGE = "e.start_date <= :endIso AND " +
    "(CASE WHEN e.rrule IS NULL THEN e.end_date ELSE COALESCE(e.last_date, '9999-12-31') END) >= :startIso"

/**
 * The student's calendars, folders, calendar settings and events. Every query is scoped to one
 * account. Deletes are soft: the row keeps a deleted_at so backups and later syncs carry them, and
 * [purgeTombstones] drops them once they are old.
 *
 * Dates are ISO strings, compared as text.
 */
@Dao
interface UserCalendarDao {

    @Query("SELECT * FROM user_calendars WHERE account_id = :accountId AND deleted_at IS NULL")
    fun observeCalendars(accountId: String): Flow<List<UserCalendarEntity>>

    @Query("SELECT * FROM calendar_settings WHERE account_id = :accountId")
    fun observeSettings(accountId: String): Flow<List<CalendarSettingsEntity>>

    @Query("SELECT * FROM calendar_folders WHERE account_id = :accountId AND deleted_at IS NULL")
    fun observeFolders(accountId: String): Flow<List<CalendarFolderEntity>>

    /**
     * The live events of live calendars that can have an occurrence in [startIso]..[endIso]: a
     * one-off whose days overlap the range, or a series that starts by the end of the range and
     * has not finished before it starts. The changed occurrences of such a series come along
     * whatever their dates, so a day moved out of the range still hides the series' own occurrence.
     */
    @Query(
        "SELECT e.* FROM user_events e " +
            "INNER JOIN user_calendars c ON c.account_id = e.account_id AND c.id = e.calendar_id " +
            "WHERE e.account_id = :accountId AND e.deleted_at IS NULL AND c.deleted_at IS NULL AND (" +
            "($IN_RANGE) " +
            "OR (e.recurrence_date != '' AND e.series_id IN (" +
            "SELECT id FROM user_events WHERE account_id = :accountId AND deleted_at IS NULL AND rrule IS NOT NULL " +
            "AND start_date <= :endIso AND COALESCE(last_date, '9999-12-31') >= :startIso))" +
            ") ORDER BY e.start_date, e.start_time"
    )
    fun observeSeriesInRange(accountId: String, startIso: String, endIso: String): Flow<List<UserEventEntity>>

    @Query("SELECT * FROM user_calendars WHERE account_id = :accountId")
    suspend fun calendars(accountId: String): List<UserCalendarEntity>

    @Query("SELECT * FROM user_calendars WHERE account_id = :accountId AND id = :id")
    suspend fun calendar(accountId: String, id: String): UserCalendarEntity?

    @Query("SELECT * FROM calendar_settings WHERE account_id = :accountId")
    suspend fun settings(accountId: String): List<CalendarSettingsEntity>

    @Query("SELECT * FROM calendar_folders WHERE account_id = :accountId")
    suspend fun folders(accountId: String): List<CalendarFolderEntity>

    @Query("SELECT * FROM user_events WHERE account_id = :accountId")
    suspend fun events(accountId: String): List<UserEventEntity>

    /** Deleted rows included, which an import needs to tell a new event from a deleted one. */
    @Query("SELECT * FROM user_events WHERE account_id = :accountId AND calendar_id = :calendarId")
    suspend fun eventsOf(accountId: String, calendarId: String): List<UserEventEntity>

    @Query("SELECT * FROM user_events WHERE account_id = :accountId AND id = :id")
    suspend fun event(accountId: String, id: String): UserEventEntity?

    /** The changed occurrences of a series, deleted ones included. */
    @Query("SELECT * FROM user_events WHERE account_id = :accountId AND series_id = :seriesId AND recurrence_date != ''")
    suspend fun overridesOf(accountId: String, seriesId: String): List<UserEventEntity>

    @Upsert
    suspend fun upsertCalendars(rows: List<UserCalendarEntity>)

    @Upsert
    suspend fun upsertSettings(rows: List<CalendarSettingsEntity>)

    @Upsert
    suspend fun upsertFolders(rows: List<CalendarFolderEntity>)

    // Events are not written with @Upsert: it would turn a clash on the uid index into an update
    // of a row that does not exist, and the event would be lost without an error.
    @Insert(onConflict = OnConflictStrategy.ABORT)
    suspend fun insertEvent(row: UserEventEntity)

    @Update
    suspend fun updateEvent(row: UserEventEntity): Int

    /** Writes [rows] by id. A new row with the uid and day of another one in its calendar throws. */
    @Transaction
    suspend fun upsertEvents(rows: List<UserEventEntity>) {
        for (row in rows) if (updateEvent(row) == 0) insertEvent(row)
    }

    @Query("DELETE FROM calendar_settings WHERE account_id = :accountId AND calendar_id IN (:calendarIds)")
    suspend fun deleteSettings(accountId: String, calendarIds: List<String>)

    /**
     * Writes every row in one transaction, calendars before the events that point at them, and
     * drops the settings of [droppedSettings]. Imports, restores and edits all write through it.
     */
    @Transaction
    suspend fun applyChanges(
        accountId: String,
        calendars: List<UserCalendarEntity>,
        folders: List<CalendarFolderEntity>,
        settings: List<CalendarSettingsEntity>,
        events: List<UserEventEntity>,
        droppedSettings: List<String>,
    ) {
        if (calendars.isNotEmpty()) upsertCalendars(calendars)
        if (folders.isNotEmpty()) upsertFolders(folders)
        if (settings.isNotEmpty()) upsertSettings(settings)
        if (events.isNotEmpty()) upsertEvents(events)
        if (droppedSettings.isNotEmpty()) deleteSettings(accountId, droppedSettings)
    }

    @Query(
        "UPDATE user_calendars SET deleted_at = :now, updated_at = MAX(:now, updated_at + 1) " +
            "WHERE account_id = :accountId AND id = :calendarId AND deleted_at IS NULL"
    )
    suspend fun tombstoneCalendar(accountId: String, calendarId: String, now: Long)

    @Query(
        "UPDATE user_events SET deleted_at = :now, updated_at = MAX(:now, updated_at + 1) " +
            "WHERE account_id = :accountId AND calendar_id = :calendarId AND deleted_at IS NULL"
    )
    suspend fun tombstoneEventsOf(accountId: String, calendarId: String, now: Long)

    /** Deletes a calendar with its events and drops its settings. */
    @Transaction
    suspend fun softDeleteCalendar(accountId: String, calendarId: String, now: Long) {
        tombstoneCalendar(accountId, calendarId, now)
        tombstoneEventsOf(accountId, calendarId, now)
        deleteSettings(accountId, listOf(calendarId))
    }

    @Query(
        "UPDATE calendar_folders SET deleted_at = :now, updated_at = MAX(:now, updated_at + 1) " +
            "WHERE account_id = :accountId AND id = :folderId AND deleted_at IS NULL"
    )
    suspend fun tombstoneFolder(accountId: String, folderId: String, now: Long)

    @Query(
        "UPDATE calendar_settings SET folder_id = NULL, updated_at = MAX(:now, updated_at + 1) " +
            "WHERE account_id = :accountId AND folder_id = :folderId"
    )
    suspend fun ungroup(accountId: String, folderId: String, now: Long)

    /** Deletes a folder and takes its calendars out of it; the calendars themselves stay. */
    @Transaction
    suspend fun deleteFolder(accountId: String, folderId: String, now: Long) {
        tombstoneFolder(accountId, folderId, now)
        ungroup(accountId, folderId, now)
    }

    @Query("DELETE FROM user_events WHERE account_id = :accountId")
    suspend fun deleteEventsForAccount(accountId: String)

    @Query("DELETE FROM calendar_settings WHERE account_id = :accountId")
    suspend fun deleteSettingsForAccount(accountId: String)

    @Query("DELETE FROM calendar_folders WHERE account_id = :accountId")
    suspend fun deleteFoldersForAccount(accountId: String)

    @Query("DELETE FROM user_calendars WHERE account_id = :accountId")
    suspend fun deleteCalendarsForAccount(accountId: String)

    /** Removes everything the account has; deleting the account row cascades to the same end. */
    @Transaction
    suspend fun deleteForAccount(accountId: String) {
        deleteEventsForAccount(accountId)
        deleteSettingsForAccount(accountId)
        deleteFoldersForAccount(accountId)
        deleteCalendarsForAccount(accountId)
    }

    @Query("DELETE FROM user_events WHERE deleted_at IS NOT NULL AND deleted_at < :before")
    suspend fun purgeEvents(before: Long)

    @Query("DELETE FROM user_calendars WHERE deleted_at IS NOT NULL AND deleted_at < :before")
    suspend fun purgeCalendars(before: Long)

    @Query("DELETE FROM calendar_folders WHERE deleted_at IS NOT NULL AND deleted_at < :before")
    suspend fun purgeFolders(before: Long)

    /** Drops rows of every account deleted before [before]. */
    @Transaction
    suspend fun purgeTombstones(before: Long) {
        purgeEvents(before)
        purgeCalendars(before)
        purgeFolders(before)
    }

}
