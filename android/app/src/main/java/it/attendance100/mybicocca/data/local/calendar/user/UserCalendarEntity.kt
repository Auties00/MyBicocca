package it.attendance100.mybicocca.data.local.calendar.user

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.ForeignKey
import it.attendance100.mybicocca.data.local.account.AccountEntity

/**
 * Row of `user_calendars`: a calendar the student created, imported or copied. Deleting one keeps
 * the row with [deletedAt] set, so a backup carries the delete.
 *
 * @property kind An open set (LOCAL, IMPORTED, ...): a value this build does not know is kept.
 * @property originFileName The origin columns are all null for a calendar made in the app.
 */
@Entity(
    tableName = "user_calendars",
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
data class UserCalendarEntity(
    @ColumnInfo(name = "account_id") val accountId: String,
    val id: String,
    val kind: String,
    val name: String,
    val description: String?,
    @ColumnInfo(name = "owner_id") val ownerId: String?,
    @ColumnInfo(name = "origin_file_name") val originFileName: String?,
    @ColumnInfo(name = "origin_ics_name") val originIcsName: String?,
    @ColumnInfo(name = "origin_prod_id") val originProdId: String?,
    @ColumnInfo(name = "origin_copied_from") val originCopiedFrom: String?,
    @ColumnInfo(name = "origin_imported_at") val originImportedAt: Long?,
    @ColumnInfo(name = "created_at") val createdAt: Long,
    @ColumnInfo(name = "updated_at") val updatedAt: Long,
    @ColumnInfo(name = "deleted_at") val deletedAt: Long?,
)
