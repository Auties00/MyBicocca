package it.attendance100.mybicocca.data.local.careercourse

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.PrimaryKey

/**
 * One course of a career's approved study plan, as the e-learning index needs it: its code and
 * the plan's year of course, which is never read from a Moodle id number. Replaced wholesale on
 * each sync of the career.
 *
 * @property offerYear The academic year the course is offered to the student in, as its start year.
 */
@Entity(tableName = "career_courses", primaryKeys = ["career_id", "activity_code"])
data class CareerCourseEntity(
    @ColumnInfo(name = "career_id") val careerId: Long,
    @ColumnInfo(name = "activity_code") val activityCode: String,
    val name: String,
    @ColumnInfo(name = "course_year") val courseYear: Int,
    @ColumnInfo(name = "offer_year") val offerYear: Int,
)

/**
 * A course hosting a shared one in an academic year: the Moodle space with the material is the
 * host's, under the host's code, which changes from year to year.
 */
@Entity(
    tableName = "career_course_hosts",
    primaryKeys = ["career_id", "activity_code", "academic_year", "host_code"],
)
data class CareerCourseHostEntity(
    @ColumnInfo(name = "career_id") val careerId: Long,
    @ColumnInfo(name = "activity_code") val activityCode: String,
    @ColumnInfo(name = "academic_year") val academicYear: Int,
    @ColumnInfo(name = "host_code") val hostCode: String,
)

/** When a career's plan courses were last read from Esse3. */
@Entity(tableName = "career_course_sync_state")
data class CareerCourseSyncStateEntity(
    @PrimaryKey @ColumnInfo(name = "career_id") val careerId: Long,
    @ColumnInfo(name = "last_refreshed_at_ms") val lastRefreshedAtMs: Long,
)
