package it.attendance100.mybicocca.data.local.calendar.user

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.ForeignKey
import it.attendance100.mybicocca.data.local.account.AccountEntity

/** Row of `calendar_folders`: a private, flat folder ("cartella") calendars are filed in. */
@Entity(
    tableName = "calendar_folders",
    primaryKeys = ["account_id", "id"],
    foreignKeys = [
        ForeignKey(
            entity = AccountEntity::class,
            parentColumns = ["id"],
            childColumns = ["account_id"],
            onDelete = ForeignKey.CASCADE,
        ),
    ],
)
data class CalendarFolderEntity(
    @ColumnInfo(name = "account_id") val accountId: String,
    val id: String,
    val name: String,
    @ColumnInfo(name = "sort_order") val sortOrder: Int,
    val collapsed: Boolean,
    @ColumnInfo(name = "created_at") val createdAt: Long,
    @ColumnInfo(name = "updated_at") val updatedAt: Long,
    @ColumnInfo(name = "deleted_at") val deletedAt: Long?,
)
