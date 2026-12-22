package it.attendance100.mybicocca.data.local.calendar.external

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.ForeignKey
import it.attendance100.mybicocca.data.local.account.AccountEntity

/**
 * Row of `calendar_folders` (table name preserved for Room schema v9 stability): an external
 * calendar the student added beside their account's — another programme's courses or a shared
 * calendar opened from a link. [courses] holds the course rows as the share link writes them.
 */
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
data class ExternalCalendarEntity(
    @ColumnInfo(name = "account_id") val accountId: String,
    val id: String,
    val kind: String,
    val name: String,
    @ColumnInfo(name = "academic_year") val academicYear: Int,
    @ColumnInfo(name = "programme_code") val programmeCode: String,
    @ColumnInfo(name = "include_lessons") val includeLessons: Boolean,
    @ColumnInfo(name = "include_exams") val includeExams: Boolean,
    val courses: String,
    @ColumnInfo(name = "program_id") val programId: Long?,
    @ColumnInfo(name = "department_code") val departmentCode: String?,
    @ColumnInfo(name = "programme_name") val programmeName: String?,
    @ColumnInfo(name = "sort_order") val sortOrder: Int,
    @ColumnInfo(name = "created_at") val createdAt: Long,
    @ColumnInfo(name = "updated_at") val updatedAt: Long,
    @ColumnInfo(name = "label", defaultValue = "NULL") val label: String? = null,
)

/**
 * Row of `calendar_settings`: what the student changed about one source of a calendar group
 * (`career:123/lesson`) or about an external calendar (`folder:<uuid>`). A null column keeps the
 * default.
 */
@Entity(
    tableName = "calendar_settings",
    primaryKeys = ["account_id", "key"],
    foreignKeys = [
        ForeignKey(
            entity = AccountEntity::class,
            parentColumns = ["id"],
            childColumns = ["account_id"],
            onDelete = ForeignKey.CASCADE,
        ),
    ],
)
data class CalendarSettingsEntity(
    @ColumnInfo(name = "account_id") val accountId: String,
    val key: String,
    @ColumnInfo(name = "color_key") val colorKey: String?,
    val visible: Boolean?,
    val collapsed: Boolean?,
    @ColumnInfo(name = "updated_at") val updatedAt: Long,
)
