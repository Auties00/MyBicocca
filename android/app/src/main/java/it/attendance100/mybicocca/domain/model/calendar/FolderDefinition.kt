package it.attendance100.mybicocca.domain.model.calendar

/**
 * One course of a folder: what a share link carries, and what the calendar needs to find the
 * course's lessons and exam dates without the sharer's study plan.
 *
 * @property activityCode `adCod`.
 * @property offerYear The academic year the course is taken in (`aaOffId`).
 * @property courseYear The year of course it belongs to; 0 when unknown.
 * @property programmeCode The programme (`cdsCod`) the course is offered under, set only when it
 *   is not the folder's own.
 * @property stream The lecture stream chosen (`T1`); null when none is.
 * @property unitIds The logistic units (`adLogId`) the sharer's own partitions point at: a shared
 *   course is listed only under the course hosting it, and these lead to it.
 */
data class FolderCourse(
    val activityCode: String,
    val name: String,
    val offerYear: Int,
    val courseYear: Int,
    val programmeCode: String? = null,
    val stream: String? = null,
    val exerciseGroup: String? = null,
    val labGroup: String? = null,
    val unitIds: List<Long> = emptyList(),
)

/** What a folder shows of its courses: their lessons, their exam dates, or both. */
data class FolderInclude(val lessons: Boolean = true, val exams: Boolean = true)

/**
 * A folder of courses, as a share link carries it and as a folder of another programme or one
 * imported from a link is stored. Nothing personal goes in: no student ids, bookings or grades.
 *
 * @property academicYear The academic year the folder is for, by the year it starts in.
 * @property programmeCode The programme (`cdsCod`) the folder is about.
 */
data class FolderDefinition(
    val name: String,
    val academicYear: Int,
    val programmeCode: String,
    val include: FolderInclude,
    val courses: List<FolderCourse>,
) {
    companion object {
        /** The longest name a folder keeps; longer ones are cut. */
        const val NAME_MAX = 80

        /** The most courses one folder holds. */
        const val COURSES_MAX = 60
    }
}
