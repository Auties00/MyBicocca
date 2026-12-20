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
 * A lecturer's hours of one kind in a partition.
 *
 * @property name Full name, first name first: "Alberto Dennunzio".
 * @property lecture Whether the hours are lectures (`tipoCreCod == "LEZ"`) rather than exercises or labs.
 */
data class Lecturer(
    val name: String,
    val hours: Float = 0f,
    val lecture: Boolean = true,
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
 * @property lecturers Who teaches the partition (`CaricoDocenti`), one entry per kind of hours.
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
    val lecturers: List<Lecturer> = emptyList(),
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

    /** Whether the partitions could offer a choice, before knowing which of them have lessons. */
    val mayBeSplit: Boolean
        get() {
            val codes = partitions.map { it.parsed }.distinctBy { it.code }
            return codes.count { it is PartitionCode.Stream } >= 2 ||
                codes.filterIsInstance<PartitionCode.Group>().groupBy { it.kind }.any { it.value.size >= 2 }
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
 * @property programmeName The programme's name (`cdsDes`), known for an [added] course.
 * @property added Whether the student added the course from another programme: it is in no plan
 *   and has no transcript row, and [courseYear] is the year group it was added to.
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
    val programmeName: String? = null,
    val added: Boolean = false,
)

/**
 * A course of another degree programme the student added to their list, as the selection keeps it:
 * enough to list it and find its lessons again without a study plan naming it.
 *
 * @property offerYear The academic year it was searched in, which is the year group it sits in.
 */
data class AddedCourse(
    val activityCode: String,
    val name: String,
    val offerYear: Int,
    val programmeCode: String? = null,
    val programmeName: String? = null,
)

/**
 * A course some programme offers in an academic year: one result of the search for courses to add.
 *
 * @property periodCodes The teaching periods of its partitions: `S1`, `S2`, `A1` for a whole year.
 */
data class OfferedCourse(
    val activityCode: String,
    val name: String,
    val academicYear: Int,
    val programmeCode: String? = null,
    val programmeName: String? = null,
    val periodCodes: List<String> = emptyList(),
) {
    fun toAdded() = AddedCourse(activityCode, name, academicYear, programmeCode, programmeName)
}

/**
 * What a search for courses to add found.
 *
 * @property truncated Whether Esse3 had more than it returned, so a longer text finds the rest.
 */
data class CourseSearchResult(
    val courses: List<OfferedCourse>,
    val truncated: Boolean = false,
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

    /** What the selection keeps of a course the student added; null for a course of the plan. */
    val asAdded: AddedCourse?
        get() = if (!course.added) null else AddedCourse(
            activityCode = course.activityCode,
            name = course.name,
            offerYear = course.offerYear,
            programmeCode = course.programmeCode,
            programmeName = course.programmeName,
        )

    /** A course with no partition in any edition has no lessons: a final exam, an internship. */
    val hasLessons: Boolean get() = editions.values.any { it.partitions.isNotEmpty() }

    /**
     * The edition whose splits the student chooses among: the current one when the course is
     * taught this year, else the one of the year it was offered to them.
     */
    fun shownEdition(currentYear: Int): CourseEdition? =
        editions[currentYear]?.takeIf { it.partitions.isNotEmpty() } ?: editions[course.offerYear]

    /** The teaching periods of the edition shown (`S1`, `S2`, `A1`), in order. */
    fun periodCodes(currentYear: Int): List<String> =
        shownEdition(currentYear)?.partitions.orEmpty()
            .mapNotNull { it.periodCode?.takeIf(String::isNotBlank) }.distinct().sorted()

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
 * The courses of one career, as loaded for the Courses step: the study plan's, then the ones the
 * student added from other programmes.
 *
 * @property currentAcademicYear The academic year [today] falls in.
 * @property outline Whether only the plan was read so far: the courses are listed with no
 *   edition yet, so nothing can be checked or chosen on them.
 * @property pendingSplits The courses whose timetable is being read to tell which of their
 *   partitions have lessons: their splits are not final yet.
 */
data class CourseCatalog(
    val careerId: CareerId,
    val currentAcademicYear: Int,
    val today: LocalDate,
    val courses: List<SelectableCourse>,
    val outline: Boolean = false,
    val pendingSplits: Set<String> = emptySet(),
) {
    fun find(activityCode: String): SelectableCourse? = courses.firstOrNull { it.activityCode == activityCode }

    /** This catalog without the courses already passed, whose lessons no longer matter to the student. */
    fun withoutPassed(): CourseCatalog =
        if (courses.none { it.course.status == CourseStatus.Passed }) this
        else copy(courses = courses.filter { it.course.status != CourseStatus.Passed })

    /**
     * Whether the timetable of [activityCode] is still to read: its edition shown may be split
     * and nothing says yet which of its partitions have lessons.
     */
    fun needsSplits(activityCode: String): Boolean {
        if (outline || activityCode in pendingSplits) return false
        val edition = find(activityCode)?.shownEdition(currentAcademicYear) ?: return false
        return edition.published == null && edition.mayBeSplit
    }

    /**
     * The courses whose timetables are read as the list opens: the ones still to pass and the
     * [checked] ones. A passed course is rarely checked, so its timetable waits until it is.
     */
    fun splitsToLoad(checked: Set<String>): Set<String> =
        courses.filter { it.course.status != CourseStatus.Passed || it.activityCode in checked }
            .map { it.activityCode }
            .filterTo(LinkedHashSet(), ::needsSplits)

    /** This catalog with [activityCodes] marked as having their timetable read. */
    fun awaitingSplits(activityCodes: Set<String>): CourseCatalog =
        if (activityCodes.isEmpty()) this else copy(pendingSplits = pendingSplits + activityCodes)

    /**
     * This catalog once the timetables of [asked] were read: every course [loaded] knows the
     * lessons of takes its editions from there, and [asked] are no longer pending. [loaded] is
     * null when the timetables could not be read, which leaves every partition on offer.
     */
    fun withSplits(loaded: CourseCatalog?, asked: Set<String>): CourseCatalog {
        val marked = loaded?.courses.orEmpty()
            .filter { it.shownEdition(loaded!!.currentAcademicYear)?.published != null }
            .associateBy { it.activityCode }
        return copy(
            courses = courses.map { course -> marked[course.activityCode]?.let { course.copy(editions = it.editions) } ?: course },
            pendingSplits = pendingSplits - asked,
        )
    }

    /**
     * The year of course whose group stands for [academicYear], going by the plan's own courses;
     * 0, the group of activities outside the plan's years, when none does.
     */
    fun courseYearOf(academicYear: Int): Int =
        years.firstOrNull { year -> year.academicYear == academicYear && year.courses.any { !it.course.added } }
            ?.courseYear ?: 0

    /**
     * Whether courses of other programmes can be added to [year]: it stands for an academic year
     * that has come, since a later one has no offer to search yet.
     */
    fun acceptsAddedCourses(year: CourseYear): Boolean =
        !outline && year.courseYear > 0 && year.academicYear in 1..currentAcademicYear

    /** This catalog with [course] listed in the group of its offering year; unchanged when it is listed already. */
    fun adding(course: AddedCourse, editions: Map<Int, CourseEdition> = emptyMap()): CourseCatalog =
        if (find(course.activityCode) != null) this
        else copy(
            courses = courses + SelectableCourse(
                course = PlanCourse(
                    activityCode = course.activityCode,
                    name = course.name,
                    courseYear = courseYearOf(course.offerYear),
                    offerYear = course.offerYear,
                    programmeCode = course.programmeCode,
                    status = CourseStatus.Planned,
                    programmeName = course.programmeName,
                    added = true,
                ),
                editions = editions,
            ),
        )

    /** The courses by year of course, each year ordered by teaching period and then by name. */
    val years: List<CourseYear>
        get() = courses.groupBy { it.course.courseYear }
            .toSortedMap()
            .map { (year, courses) ->
                CourseYear(
                    courseYear = year,
                    academicYear = courses.filter { !it.course.added }.ifEmpty { courses }
                        .groupingBy { it.course.offerYear }.eachCount()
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
