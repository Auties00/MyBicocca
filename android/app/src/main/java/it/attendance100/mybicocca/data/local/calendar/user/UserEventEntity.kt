package it.attendance100.mybicocca.data.local.calendar.user

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.ForeignKey
import androidx.room.Index

/**
 * Row of `user_events`: a one-off, a repeating series, or one changed occurrence of a series.
 *
 * The unique (account_id, calendar_id, uid, recurrence_date) index is what keeps an import from
 * adding the same event twice. [recurrenceDate] is "" for anything that is not a changed
 * occurrence, because SQLite treats every NULL as distinct in a unique index.
 *
 * @property exDates The skipped days, sorted and comma-joined; "" when there are none.
 * @property lastDate The end date of the series' last occurrence; null when it repeats forever or
 *   does not repeat. Lets the range query skip finished series without expanding them.
 */
@Entity(
    tableName = "user_events",
    primaryKeys = ["account_id", "id"],
    foreignKeys = [
        ForeignKey(
            entity = UserCalendarEntity::class,
            parentColumns = ["account_id", "id"],
            childColumns = ["account_id", "calendar_id"],
            onDelete = ForeignKey.CASCADE,
        ),
    ],
    indices = [
        Index(value = ["account_id", "calendar_id", "uid", "recurrence_date"], unique = true),
        Index("account_id", "start_date"),
        Index("account_id", "last_date"),
        Index("account_id", "series_id"),
    ],
)
data class UserEventEntity(
    @ColumnInfo(name = "account_id") val accountId: String,
    val id: String,
    @ColumnInfo(name = "calendar_id") val calendarId: String,
    val uid: String,
    val title: String,
    val notes: String?,
    val location: String?,
    val url: String?,
    @ColumnInfo(name = "course_activity_code") val courseActivityCode: String?,
    @ColumnInfo(name = "course_name") val courseName: String?,
    @ColumnInfo(name = "start_date") val startDate: String,
    @ColumnInfo(name = "end_date") val endDate: String,
    @ColumnInfo(name = "all_day") val allDay: Boolean,
    @ColumnInfo(name = "start_time") val startTime: String?,
    @ColumnInfo(name = "end_time") val endTime: String?,
    @ColumnInfo(name = "time_zone") val timeZone: String,
    val rrule: String?,
    @ColumnInfo(name = "ex_dates") val exDates: String,
    @ColumnInfo(name = "last_date") val lastDate: String?,
    @ColumnInfo(name = "series_id") val seriesId: String?,
    @ColumnInfo(name = "recurrence_date") val recurrenceDate: String,
    val status: String,
    val sequence: Int,
    @ColumnInfo(name = "created_at") val createdAt: Long,
    @ColumnInfo(name = "updated_at") val updatedAt: Long,
    @ColumnInfo(name = "deleted_at") val deletedAt: Long?,
)
