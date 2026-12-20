package it.attendance100.mybicocca.data.local.notification

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.Query
import kotlinx.coroutines.flow.Flow

@Dao
interface NotificationHistoryDao {
    @Query("SELECT * FROM notification_history ORDER BY created_at_ms DESC, history_id DESC")
    fun observeAll(): Flow<List<NotificationHistoryEntity>>

    @Query("SELECT COUNT(*) FROM notification_history WHERE read_at_ms IS NULL")
    fun observeUnreadCount(): Flow<Int>

    @Insert
    suspend fun insert(entry: NotificationHistoryEntity)

    @Query("UPDATE notification_history SET read_at_ms = :readAtMs WHERE history_id = :historyId AND read_at_ms IS NULL")
    suspend fun markRead(historyId: Long, readAtMs: Long)

    @Query("DELETE FROM notification_history")
    suspend fun deleteAll()
}
