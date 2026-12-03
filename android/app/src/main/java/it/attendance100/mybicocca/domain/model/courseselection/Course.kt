package it.attendance100.mybicocca.domain.model.courseselection

import it.attendance100.mybicocca.domain.model.career.CareerId
import java.time.LocalDate

/** Where a course stands in the student's transcript. */
enum class CourseStatus {
    /** The transcript row is passed (`S`). */
    Passed,

    /** Attendance is recorded, the exam is still to pass (`F`). */
    Attended,

    /** The row exists but nothing happened on it yet (`P`). */
    Planned,

    /** The plan lists the course and the transcript has no row for it: a course of a later year. */
    NotStarted,
}

/**
 * A teaching unit a logistic partition is taught for.
 *
 * @property activityCode The course (`adCod`) the unit belongs to.
 * @property unitCode The unit's own code (`udCod`).
 * @property master Whether this is the unit the partition is owned by (`masterFlg == 1`).
 * @property programmeCode The programme (`cdsCod`) of the unit's course.
 */
data class TeachingUnit(
    val activityCode: String,
    val unitCode: String,
    val master: Boolean,
    val programmeCode: String? = null,
)

/**
 * One logistic partition of a course's edition: a lecture stream or a group, with the keys its
 * lessons carry on EasyStaff.
 *
 * @property code `domPartCod`, e.g. `T1`, `T1GEA`, `N0`.
 * @property description `domPartDes`, e.g. "T1 FRONTALE TURNO 1".
 * @property factorCode `fatPartCod`: `A1` is a split by surname.
 * @property periodCode `partCod`: `S1`, `S2`.
 * @property activityLogId `adLogId` of the logistic unit the partition belongs to.
 * @property areaId `uGovArId`; EasyStaff names the partition's lessons `EC<areaId>`.
 * @property units Every teaching unit the partition is taught for, the ones of other courses
 *   that share it included.
 * @property programmeCode The programme (`cdsCod`) of the partition's logistics row: the
 *   programme whose timetable lists its lessons.
 * @property start First day of the teaching period, when the logistics row has one.
 * @property end Last day of the teaching period.
 */
data class CoursePartition(
    val code: String,
    val description: String? = null,
    val factorCode: String? = null,
    val periodCode: String? = null,
    val activityLogId: Long = 0L,
    val areaId: Long? = null,
    val units: List<TeachingUnit> = emptyList(),
    val programmeCode: String? = null,
    val start: LocalDate? = null,
    val end: LocalDate? = null,
) {
    val parsed: PartitionCode get() = PartitionCode.parse(code)

    /** The course that owns the partition, when its master unit says so. */
    val master: TeachingUnit? get() = units.firstOrNull { it.master }

    /** Every unit code of the partition, whichever course it belongs to. */
    val unitCodes: Set<String> get() = units.mapTo(LinkedHashSet()) { it.unitCode }

    /** The unit codes that belong to [activityCode]. */
    fun unitCodesOf(activityCode: String): Set<String> =
        units.filter { it.activityCode == activityCode }.mapTo(LinkedHashSet()) { it.unitCode }
}

/**
 * Which partitions of an edition have lessons on EasyStaff.
 *
 * @property anyLessons Whether the course has any lesson published for the edition, matched to a
 *   partition or not.
 * @property areaIds The partitions with lessons, by their `uGovArId`.
 */
data class PublishedLessons(
    val anyLessons: Boolean,
    val areaIds: Set<Long>,
)

/**
 * A course as it is taught in one academic year.
 *
 * @property published What EasyStaff has published for the edition, or null when it was not asked.
 */
data class CourseEdition(
    val academicYear: Int,
    val partitions: List<CoursePartition>,
    val published: PublishedLessons? = null,
) {
    /** The courses hosting this one: the master courses of its partitions, when not [activityCode] itself. */
    fun hostActivityCodes(activityCode: String): Set<String> =
        partitions.mapNotNull { it.master?.activityCode }
            .filterTo(LinkedHashSet()) { it != activityCode }

    /** The unit codes of [activityCode] across the edition's partitions. */
    fun unitCodesOf(activityCode: String): Set<String> =
        partitions.flatMapTo(LinkedHashSet()) { it.unitCodesOf(activityCode) }

    /**
     * The partitions a student can choose among: those with lessons on EasyStaff once the course
     * has any lesson published for the edition, all of them while nothing is published.
     */
    val offeredPartitions: List<CoursePartition>
        get() {
            val published = published
            val offered = if (published != null && published.anyLessons) {
                partitions.filter { it.areaId != null && it.areaId in published.areaIds }
            } else {
                partitions
            }
            return offered.distinctBy { it.code }
        }
}

/**
 * A course of the approved study plan, joined to its transcript row.
 *
 * @property activityCode `adCod`.
 * @property name `adDes`.
 * @property courseYear Year of course the plan puts it in (`annoCorso`).
 * @property offerYear The academic year the student was offered it (`aaOffId`): of the transcript
 *   row when there is one, else of the plan activity.
 * @property programmeCode The programme (`cdsCod`) the course is offered under.
 * @property grade The grade of a passed course, when it has a numeric one.
 * @property transcriptRowId `adsceId` of the transcript row, null when the course has none yet.
 */
data class PlanCourse(
    val activityCode: String,
    val name: String,
    val courseYear: Int,
    val offerYear: Int,
    val programmeCode: String?,
    val status: CourseStatus,
    val grade: Int? = null,
    val cumLaude: Boolean = false,
    val transcriptRowId: Long? = null,
)

/**
 * A course the student can put in the calendar: the plan course with the editions the choice is
 * made on.
 *
 * @property editions The editions loaded for the course, by academic year: the year it was
 *   offered to the student and the current one.
 * @property ownPartitionCodes The partitions Esse3 already puts the student in, by academic year.
 *   Esse3 names one only for courses that are not split.
 */
data class SelectableCourse(
    val course: PlanCourse,
    val editions: Map<Int, CourseEdition> = emptyMap(),
    val ownPartitionCodes: Map<Int, List<String>> = emptyMap(),
) {
    val activityCode: String get() = course.activityCode

    /** A course with no partition in any edition has no lessons: a final exam, an internship. */
    val hasLessons: Boolean get() = editions.values.any { it.partitions.isNotEmpty() }

    /**
     * The edition whose splits the student chooses among: the current one when the course is
     * taught this year, else the one of the year it was offered to them.
     */
    fun shownEdition(currentYear: Int): CourseEdition? =
        editions[currentYear]?.takeIf { it.partitions.isNotEmpty() } ?: editions[course.offerYear]

    /** Sort key of the course within its year: the earliest teaching period of the edition shown. */
    fun periodOrder(currentYear: Int): String =
        shownEdition(currentYear)?.partitions?.mapNotNull { it.periodCode?.takeIf(String::isNotBlank) }?.minOrNull()
            ?: NO_PERIOD

    private companion object {
        /** Sorts after every real period code. */
        const val NO_PERIOD = "￿"
    }
}

/**
 * The courses of one career, as loaded for the Courses step.
 *
 * @property currentAcademicYear The academic year [today] falls in.
 */
data class CourseCatalog(
    val careerId: CareerId,
    val currentAcademicYear: Int,
    val today: LocalDate,
    val courses: List<SelectableCourse>,
) {
    fun find(activityCode: String): SelectableCourse? = courses.firstOrNull { it.activityCode == activityCode }

    /** The courses by year of course, each year ordered by teaching period and then by name. */
    val years: List<CourseYear>
        get() = courses.groupBy { it.course.courseYear }
            .toSortedMap()
            .map { (year, courses) ->
                CourseYear(
                    courseYear = year,
                    academicYear = courses.groupingBy { it.course.offerYear }.eachCount()
                        .entries.sortedWith(compareByDescending<Map.Entry<Int, Int>> { it.value }.thenBy { it.key })
                        .first().key,
                    courses = courses.sortedWith(
                        compareBy({ it.periodOrder(currentAcademicYear) }, { it.course.name.lowercase() }),
                    ),
                )
            }
}

/**
 * One year of course of a career.
 *
 * @property academicYear The academic year most of its courses were offered in.
 */
data class CourseYear(
    val courseYear: Int,
    val academicYear: Int,
    val courses: List<SelectableCourse>,
)
