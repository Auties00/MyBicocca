package it.attendance100.mybicocca.data.courseselection

import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.data.auth.SessionManager
import it.attendance100.mybicocca.data.local.settings.CourseSelectionStore
import it.attendance100.mybicocca.data.mapper.calendar.toLesson
import it.attendance100.mybicocca.data.remote.easystaff.dto.EasyStaffScheduleCell
import it.attendance100.mybicocca.data.remote.esse3.api.Esse3Api
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendar
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.courseselection.CourseEdition
import it.attendance100.mybicocca.domain.model.courseselection.CourseEditionKey
import it.attendance100.mybicocca.domain.model.courseselection.CoursePartition
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelection
import it.attendance100.mybicocca.domain.model.courseselection.CourseStatus
import it.attendance100.mybicocca.domain.model.courseselection.LessonKeys
import it.attendance100.mybicocca.domain.model.courseselection.PlanCourse
import it.attendance100.mybicocca.domain.model.courseselection.SelectedCourse
import it.attendance100.mybicocca.domain.model.courseselection.SplitChoice
import it.attendance100.mybicocca.domain.model.courseselection.SplitOptions
import it.attendance100.mybicocca.domain.model.courseselection.academicYearOf
import it.attendance100.mybicocca.domain.model.courseselection.defaultSelection
import it.attendance100.mybicocca.domain.model.courseselection.publishedLessons
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.YearMonth
import java.time.temporal.TemporalAdjusters
import javax.inject.Inject
import javax.inject.Singleton

/**
 * The calendar's lessons: the EasyStaff timetable cells of the courses the student selected, for
 * the edition of each course taught in the month's academic year. A course taken in an earlier
 * year and taught again this year therefore shows this year's lessons. The timetables are read
 * a week at a time, only the weeks the month touches. Cells are tied to a course by identifier, deduplicated by event id (a shared course's lessons come under its own
 * code and its host's with the same ids) and filtered by the split the student chose.
 */
@Singleton
class CourseLessonSource @Inject constructor(
    private val sessionManager: SessionManager,
    private val catalogSource: CourseCatalogSource,
    private val store: CourseSelectionStore,
    private val publicEsse3: PublicEsse3,
) {

    /**
     * The lessons of [month] for the selected courses of [career]. [refetch] asks EasyStaff for the
     * timetables again instead of reusing the weeks still in memory. Throws when Esse3 or
     * EasyStaff cannot be read.
     */
    suspend fun lessons(
        accountId: AccountId,
        career: Career,
        month: YearMonth,
        refetch: Boolean = false,
    ): List<CalendarEvent.Lesson> {
        val esse3 = sessionManager.esse3()
        val selection = selection(esse3, accountId, career)
        if (selection.courses.isEmpty()) return emptyList()
        val academicYear = academicYearOf(month)
        val planned = catalogSource.planCourses(esse3, career).associateBy { it.activityCode }
        // A selected course that left the plan keeps its lessons: the selection is the student's
        // word. One added from another programme was never in the plan and is read as it was saved.
        val courses = selection.courses.map { selected -> selected to (planned[selected.activityCode] ?: selected.asCourse()) }
        val editions = catalogSource.editions(esse3, career, courses.map { (_, course) -> course to academicYear })
        val matched = matchLessons(career, courses, month, refetch) { course ->
            editions[CourseEditionKey(course.activityCode, academicYear)]?.edition
        }
        // Lessons take the course's name as the plan, or the student when adding it, gives it, as on
        // the web: EasyStaff may list them under a variant's or a host course's name.
        val names = selection.courses.mapNotNull { selected ->
            (planned[selected.activityCode]?.name ?: selected.added?.name)?.let { selected.activityCode to it }
        }.toMap()
        val start = month.atDay(1)
        val end = month.atEndOfMonth()
        return matched.asSequence()
            .mapNotNull { (cell, activityCode) -> cell.toLesson(CalendarScope.Career(career.id), activityCode, names[activityCode]) }
            .filter { it.date in start..end }
            .distinctBy { it.id }
            .toList()
    }

    /**
     * The lessons of [month] for the courses of [calendar], with the splits it names, when the
     * month falls in the calendar's academic year. The calendar's programme stands for a career:
     * the editions come from the public logistics, a shared course's through the unit ids the
     * calendar carries. Throws when Esse3 or EasyStaff cannot be read.
     */
    suspend fun externalLessons(calendar: ExternalCalendar, month: YearMonth, refetch: Boolean = false): List<CalendarEvent.Lesson> {
        val definition = calendar.definition
        val academicYear = academicYearOf(month)
        if (!definition.include.lessons || definition.courses.isEmpty() || academicYear != definition.academicYear) return emptyList()
        val career = catalogSource.programmeCareer(definition.programmeCode, calendar.programId ?: 0L)
        val courses = definition.courses.map { course ->
            SelectedCourse(
                activityCode = course.activityCode,
                split = SplitChoice(course.stream, course.exerciseGroup, course.labGroup),
            ) to PlanCourse(
                activityCode = course.activityCode,
                name = course.name,
                courseYear = course.courseYear,
                offerYear = course.offerYear,
                programmeCode = course.programmeCode ?: definition.programmeCode,
                status = CourseStatus.Planned,
                added = course.programmeCode != null && course.programmeCode != definition.programmeCode,
            )
        }
        val editions = catalogSource.editions(
            esse3 = publicEsse3.api,
            career = career,
            requests = courses.map { (_, course) -> course to academicYear },
            extraUnits = definition.courses.associate { it.activityCode to it.unitIds.toSet() },
        )
        val matched = matchLessons(career, courses, month, refetch) { course ->
            editions[CourseEditionKey(course.activityCode, academicYear)]?.edition
        }
        val names = definition.courses.associate { it.activityCode to it.name }
        val start = month.atDay(1)
        val end = month.atEndOfMonth()
        return matched.asSequence()
            .mapNotNull { (cell, activityCode) -> cell.toLesson(calendar.scope, activityCode, names[activityCode]) }
            .filter { it.date in start..end }
            .distinctBy { it.id }
            .toList()
    }

    /**
     * The selection the calendar shows: the saved one, or, for an account that never saved one,
     * the default selection with no split chosen. The default isn't saved, so it keeps following
     * the semesters until the student saves a selection.
     */
    suspend fun selection(esse3: Esse3Api, accountId: AccountId, career: Career): CourseSelection =
        store.selection(accountId, career.id)
            ?: catalogSource.catalog(esse3, career, LocalDate.now(AppClock.clock)).defaultSelection()

    /**
     * The cells of every selected course's edition in the weeks of [month], each with the course
     * it belongs to. The programmes read are the career's and the course's plus those of the
     * edition's partitions, which for a shared course is its host's.
     */
    private suspend fun matchLessons(
        career: Career,
        courses: List<Pair<SelectedCourse, PlanCourse>>,
        month: YearMonth,
        refetch: Boolean,
        editionOf: (PlanCourse) -> CourseEdition?,
    ): List<Pair<EasyStaffScheduleCell, String>> = coroutineScope {
        val academicYear = academicYearOf(month)
        val programmes = courses.associate { (_, course) ->
            course.activityCode to catalogSource.programmesOf(career, course, editionOf(course)?.partitions.orEmpty())
        }
        val mondays = month.coveringMondays()
        val cells = programmes.values.flatten().distinct().associateWith { programme ->
            mondays.map { monday -> async { catalogSource.weekCells(academicYear, programme, monday, refetch) } }
        }.mapValues { it.value.awaitAll().flatten() }
        // Which partitions have lessons is a fact of the whole year, asked only for a course with a split chosen.
        val yearCodes = courses.filter { (selected, _) -> !selected.split.isEmpty }
            .flatMap { (_, course) -> programmes.getValue(course.activityCode) }
            .distinct()
            .associateWith { programme -> async { catalogSource.subjectCodes(academicYear, programme) } }
            .mapValues { it.value.await() }

        val seen = HashSet<String>()
        courses.flatMap { (selected, course) ->
            val partitions = editionOf(course)?.partitions.orEmpty()
            val keys = LessonKeys(course.activityCode, partitions)
            val own = programmes.getValue(course.activityCode).flatMap { cells[it].orEmpty() }
                .filter { keys.matches(it.subjectCode.orEmpty(), it.generalCode) }
            val listed = programmes.getValue(course.activityCode).flatMap { yearCodes[it].orEmpty() }
            val split = splitFor(selected, academicYear, partitions, own, listed, keys)
            followedCells(own, keys, split).filter { seen.add(it.id!!) }.map { it to course.activityCode }
        }
    }

    /**
     * The split to filter the edition with: the chosen one, by code, without the parts this
     * edition does not offer. A stream chosen on another year's edition and missing here filters
     * nothing, so the course shows all its lessons instead of none. What the edition offers is
     * told by the subject codes its timetables list for the year, [yearCodes], and by the month's
     * own cells, which also carry the general code.
     */
    private fun splitFor(
        selected: SelectedCourse,
        academicYear: Int,
        partitions: List<CoursePartition>,
        cells: List<EasyStaffScheduleCell>,
        yearCodes: List<String>,
        keys: LessonKeys,
    ): SplitChoice {
        if (selected.split.isEmpty) return SplitChoice.None
        val published = publishedLessons(
            activityCode = keys.activityCode,
            partitions = partitions,
            cells = cells.asSequence().map { it.subjectCode.orEmpty() to it.generalCode } +
                yearCodes.asSequence().map { it to null },
        )
        return SplitOptions.of(CourseEdition(academicYear, partitions, published)).sanitize(selected.split)
    }

    private fun SelectedCourse.asCourse() = PlanCourse(
        activityCode = activityCode,
        name = added?.name ?: activityCode,
        courseYear = 0,
        offerYear = added?.offerYear ?: 0,
        programmeCode = added?.programmeCode,
        status = CourseStatus.Planned,
        programmeName = added?.programmeName,
        added = added != null,
    )
}

/**
 * The cells of one course the student follows, one per event. A joint session is listed once for
 * each partition it is held for, in an order that changes from one answer to the next: it is
 * kept when any of its partitions passes [split], and shown as the first of those by partition
 * code, so the same event always reads the same.
 */
internal fun followedCells(
    own: List<EasyStaffScheduleCell>,
    keys: LessonKeys,
    split: SplitChoice,
): List<EasyStaffScheduleCell> =
    own.filter { it.id != null }.groupBy { it.id }.values.mapNotNull { listed ->
        listed.filter { split.keeps(keys.partitionOf(it.subjectCode.orEmpty())) }.minWithOrNull(
            // A cell tied to no partition sorts last.
            compareBy({ keys.partitionOf(it.subjectCode.orEmpty())?.code ?: "￿" }, { it.subjectCode.orEmpty() }),
        )
    }

/** The Mondays of the weeks [this] month touches, the first of which may fall in the month before. */
internal fun YearMonth.coveringMondays(): List<LocalDate> {
    val first = atDay(1).with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))
    return generateSequence(first) { it.plusWeeks(1) }.takeWhile { !it.isAfter(atEndOfMonth()) }.toList()
}
