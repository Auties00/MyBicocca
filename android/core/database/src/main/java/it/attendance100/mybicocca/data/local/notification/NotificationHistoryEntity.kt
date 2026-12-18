package it.attendance100.mybicocca.data.local.notification

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.PrimaryKey

/** A user-visible notification event, retained even when Android blocks its tray presentation. */
@Entity(tableName = "notification_history")
data class NotificationHistoryEntity(
    @PrimaryKey(autoGenerate = true) @ColumnInfo(name = "history_id") val historyId: Long = 0,
    @ColumnInfo(name = "channel_id") val channelId: String,
    @ColumnInfo(name = "notification_id") val notificationId: Int,
    val title: String,
    val text: String?,
    @ColumnInfo(name = "big_text") val bigText: String?,
    @ColumnInfo(name = "route_key") val routeKey: String?,
    @ColumnInfo(name = "created_at_ms") val createdAtMs: Long,
    @ColumnInfo(name = "read_at_ms") val readAtMs: Long? = null,
)
