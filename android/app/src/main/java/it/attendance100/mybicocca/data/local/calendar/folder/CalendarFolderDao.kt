package it.attendance100.mybicocca.data.local.calendar.folder

import androidx.room.Dao
import androidx.room.Query
import androidx.room.Transaction
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

/** The student's folders and what they changed about each source and folder, per account. */
@Dao
interface CalendarFolderDao {

    @Query("SELECT * FROM calendar_folders WHERE account_id = :accountId ORDER BY sort_order, created_at")
    fun observeFolders(accountId: String): Flow<List<CalendarFolderEntity>>

    @Query("SELECT * FROM calendar_folders WHERE account_id = :accountId ORDER BY sort_order, created_at")
    suspend fun folders(accountId: String): List<CalendarFolderEntity>

    @Query("SELECT * FROM calendar_folders WHERE account_id = :accountId AND id = :id")
    suspend fun folder(accountId: String, id: String): CalendarFolderEntity?

    @Upsert
    suspend fun upsertFolder(folder: CalendarFolderEntity)

    @Query("DELETE FROM calendar_folders WHERE account_id = :accountId AND id = :id")
    suspend fun deleteFolderRow(accountId: String, id: String)

    @Query("SELECT * FROM calendar_settings WHERE account_id = :accountId")
    fun observeSettings(accountId: String): Flow<List<CalendarSettingsEntity>>

    @Query("SELECT * FROM calendar_settings WHERE account_id = :accountId")
    suspend fun settings(accountId: String): List<CalendarSettingsEntity>

    @Upsert
    suspend fun upsertSettings(rows: List<CalendarSettingsEntity>)

    /** Drops the settings of a folder and of its sources: `folder:<id>` and `folder:<id>/...`. */
    @Query("DELETE FROM calendar_settings WHERE account_id = :accountId AND (key = :scopeKey OR key LIKE :scopeKey || '/%')")
    suspend fun deleteSettingsOf(accountId: String, scopeKey: String)

    @Query("DELETE FROM calendar_folders WHERE account_id = :accountId")
    suspend fun deleteFoldersOf(accountId: String)

    @Query("DELETE FROM calendar_settings WHERE account_id = :accountId")
    suspend fun deleteAllSettingsOf(accountId: String)

    /** Wipes an account's folders and settings; part of full account removal. */
    @Transaction
    suspend fun deleteForAccount(accountId: String) {
        deleteFoldersOf(accountId)
        deleteAllSettingsOf(accountId)
    }

    /** Removes a folder with what was set about it. */
    @Transaction
    suspend fun deleteFolder(accountId: String, id: String, scopeKey: String) {
        deleteFolderRow(accountId, id)
        deleteSettingsOf(accountId, scopeKey)
    }
}
