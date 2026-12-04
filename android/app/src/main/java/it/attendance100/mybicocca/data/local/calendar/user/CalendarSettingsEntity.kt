package it.attendance100.mybicocca.data.local.calendar.user

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.ForeignKey
import androidx.room.Index
import it.attendance100.mybicocca.data.local.account.AccountEntity

/**
 * Row of `calendar_settings`: how one calendar looks to the student, for system and user calendars
 * alike. A calendar with no row uses the defaults.
 *
 * [calendarId] has no foreign key because system calendars have no row, and [folderId] has none
 * because a composite SET NULL would also clear account_id: deleting a folder clears it here in the
 * same transaction instead.
 */
@Entity(
    tableName = "calendar_settings",
    primaryKeys = ["account_id", "calendar_id"],
    foreignKeys = [
        ForeignKey(
            entity = AccountEntity::class,
            parentColumns = ["id"],
            childColumns = ["account_id"],
            onDelete = ForeignKey.CASCADE,
        ),
    ],
    indices = [Index("account_id", "folder_id")],
)
data class CalendarSettingsEntity(
    @ColumnInfo(name = "account_id") val accountId: String,
    @ColumnInfo(name = "calendar_id") val calendarId: String,
    @ColumnInfo(name = "color_key") val colorKey: String?,
    val visible: Boolean,
    @ColumnInfo(name = "folder_id") val folderId: String?,
    @ColumnInfo(name = "sort_order") val sortOrder: Int,
    @ColumnInfo(name = "updated_at") val updatedAt: Long,
)
