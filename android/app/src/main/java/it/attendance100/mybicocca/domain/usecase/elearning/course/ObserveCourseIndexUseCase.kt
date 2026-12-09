package it.attendance100.mybicocca.domain.usecase.elearning.course

import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.courseselection.AddedCourse
import it.attendance100.mybicocca.domain.model.elearning.course.CourseIndex
import it.attendance100.mybicocca.domain.repository.CareerCourseRepository
import it.attendance100.mybicocca.domain.repository.CourseSelectionRepository
import it.attendance100.mybicocca.domain.repository.ExternalCalendarRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import javax.inject.Inject

/**
 * Streams the [CourseIndex] of [Account]: the plan courses of every career as last synced, the
 * courses added to each career's selection and the external calendars the student added. All local.
 */
class ObserveCourseIndexUseCase @Inject constructor(
    private val careerCourses: CareerCourseRepository,
    private val courseSelection: CourseSelectionRepository,
    private val externalCalendars: ExternalCalendarRepository,
) {
    operator fun invoke(account: Account?): Flow<CourseIndex> {
        if (account == null) return flowOf(CourseIndex.Empty)
        val careers = account.academic.careers
        val added: Flow<Map<CareerId, List<AddedCourse>>> = if (careers.isEmpty()) {
            flowOf(emptyMap())
        } else {
            combine(
                careers.map { career ->
                    courseSelection.observeSelection(account.id, career.id).map { selection ->
                        career.id to selection?.courses.orEmpty().mapNotNull { it.added }
                    }
                },
            ) { it.toMap() }
        }
        return combine(
            careerCourses.observeCourses(careers.map { it.id }),
            added.distinctUntilChanged(),
            externalCalendars.observeCalendars(account.id),
        ) { courses, addedCourses, calendars ->
            CourseIndex(careers, courses, addedCourses, calendars)
        }
    }
}
