package it.attendance100.mybicocca.data.courseselection

import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.data.auth.SessionManager
import it.attendance100.mybicocca.data.local.settings.CourseSelectionStore
import it.attendance100.mybicocca.data.mapper.calendar.toLesson
import it.attendance100.mybicocca.data.remote.easystaff.dto.EasyStaffScheduleCell
import it.attendance100.mybicocca.data.remote.esse3.api.Esse3Api
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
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
import kotlinx.coroutines.coroutineScope
import java.time.LocalDate
import java.time.YearMonth
import javax.inject.Inject
import javax.inject.Singleton

/**
 * The calendar's lessons: the EasyStaff timetable cells of the courses the student selected, for
 * the edition of each course taught in the month's academic year. A course taken in an earlier
 * year and taught again this year therefore shows this year's lessons. Cells are tied to a
 * course by identifier, deduplicated by event id (a shared course's lessons come under its own
 * code and its host's with the same ids) and filtered by the split the student chose.
 */
@Singleton
class CourseLessonSource @Inject constructor(
    private val sessionManager: SessionManager,
    private val catalogSource: CourseCatalogSource,
    private val store: CourseSelectionStore,
) {

    /**
     * The lessons of [month] for the selected courses of [career]. [refetch] asks EasyStaff for the
     * timetables again instead of reusing the year's answer still in memory. Throws when Esse3 or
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
        val matched = matchLessons(career, courses, academicYear, refetch) { course ->
            editions[CourseEditionKey(course.activityCode, academicYear)]?.edition
        }
        val start = month.atDay(1)
        val end = month.atEndOfMonth()
        return matched.asSequence()
            .mapNotNull { (cell, activityCode) -> cell.toLesson(career.id, activityCode) }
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
     * The cells of every selected course's edition, each with the course it belongs to. The
     * programmes read are the career's and the course's plus those of the edition's partitions,
     * which for a shared course is its host's.
     */
    private suspend fun matchLessons(
        career: Career,
        courses: List<Pair<SelectedCourse, PlanCourse>>,
        academicYear: Int,
        refetch: Boolean,
        editionOf: (PlanCourse) -> CourseEdition?,
    ): List<Pair<EasyStaffScheduleCell, String>> = coroutineScope {
        val programmes = courses.associate { (_, course) ->
            course.activityCode to catalogSource.programmesOf(career, course, editionOf(course)?.partitions.orEmpty())
        }
        val cells = programmes.values.flatten().distinct().associateWith { programme ->
            async { catalogSource.programmeCells(academicYear, programme, refetch) }
        }.mapValues { it.value.await() }

        val seen = HashSet<String>()
        courses.flatMap { (selected, course) ->
            val partitions = editionOf(course)?.partitions.orEmpty()
            val keys = LessonKeys(course.activityCode, partitions)
            val own = programmes.getValue(course.activityCode).flatMap { cells[it].orEmpty() }
                .filter { keys.matches(it.subjectCode.orEmpty(), it.generalCode) }
            val split = splitFor(selected, academicYear, partitions, own, keys)
            own.filter { cell ->
                val id = cell.id
                split.keeps(keys.partitionOf(cell.subjectCode.orEmpty())) && id != null && seen.add(id)
            }.map { it to course.activityCode }
        }
    }

    /**
     * The split to filter the edition with: the chosen one, by code, without the parts this
     * edition does not offer. A stream chosen on another year's edition and missing here filters
     * nothing, so the course shows all its lessons instead of none.
     */
    private fun splitFor(
        selected: SelectedCourse,
        academicYear: Int,
        partitions: List<CoursePartition>,
        cells: List<EasyStaffScheduleCell>,
        keys: LessonKeys,
    ): SplitChoice {
        if (selected.split.isEmpty) return SplitChoice.None
        val published = publishedLessons(
            activityCode = keys.activityCode,
            partitions = partitions,
            cells = cells.asSequence().map { it.subjectCode.orEmpty() to it.generalCode },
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
