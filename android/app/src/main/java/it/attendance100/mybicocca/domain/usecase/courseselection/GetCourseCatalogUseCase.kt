package it.attendance100.mybicocca.domain.usecase.courseselection

import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.courseselection.CourseCatalog
import it.attendance100.mybicocca.domain.model.courseselection.CourseSearchResult
import it.attendance100.mybicocca.domain.model.courseselection.CourseSession
import it.attendance100.mybicocca.domain.model.courseselection.OfferedCourse
import it.attendance100.mybicocca.domain.model.courseselection.without
import it.attendance100.mybicocca.domain.repository.CourseSelectionRepository
import javax.inject.Inject

/**
 * Loads the courses of a career with the splits each offers: what the Courses step and the
 * calendar's "Manage courses" list. [force] reads everything again instead of what is cached.
 * The list can grow with courses of other programmes: [search] finds them, [add] lists one.
 */
class GetCourseCatalogUseCase @Inject constructor(
    private val repository: CourseSelectionRepository,
) {
    suspend operator fun invoke(session: CourseSession, career: Career, force: Boolean = false): CourseCatalog =
        repository.getCatalog(session, career, force)

    /** The plan alone, quick to read: what to list while the full catalog loads. */
    suspend fun outline(session: CourseSession, career: Career, force: Boolean = false): CourseCatalog =
        repository.getCatalogOutline(session, career, force)

    /** Loads editions for only [courseYear] of [catalog], keeping other years untouched. */
    suspend fun year(
        session: CourseSession,
        career: Career,
        catalog: CourseCatalog,
        courseYear: Int,
        force: Boolean = false,
    ): CourseCatalog = repository.loadCatalogYear(session, career, catalog, courseYear, force)

    /**
     * [catalog] knowing which partitions of [activityCodes] have lessons, read from the
     * timetables. Slower than Esse3, so it is asked after the list is on screen.
     */
    suspend fun splits(
        session: CourseSession,
        career: Career,
        catalog: CourseCatalog,
        activityCodes: Set<String>,
    ): CourseCatalog = repository.loadSplits(session, career, catalog, activityCodes)

    /** The courses offered in [academicYear] whose name contains [query], without the ones [catalog] lists. */
    suspend fun search(
        session: CourseSession,
        catalog: CourseCatalog,
        academicYear: Int,
        query: String,
    ): CourseSearchResult = repository.searchCourses(session, academicYear, query)
        .without(catalog.courses.mapTo(HashSet()) { it.activityCode })

    /** [catalog] with [course] listed in the year group of the academic year it was searched in. */
    suspend fun add(session: CourseSession, career: Career, catalog: CourseCatalog, course: OfferedCourse): CourseCatalog =
        repository.addCourse(session, career, catalog, course)
}
