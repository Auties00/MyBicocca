package it.attendance100.mybicocca.domain.usecase.elearning.course

import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.elearning.course.CourseFilterOptions
import it.attendance100.mybicocca.domain.model.elearning.course.CourseIndex
import it.attendance100.mybicocca.domain.repository.ElearningCourseRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flowOf
import javax.inject.Inject

/**
 * Streams the e-learning tab's filter chips for [Account]: a chip per year of course of every
 * career with courses, one per folder with courses, and "Altri corsi" (see [CourseIndex]). A pure
 * local-cache transform with no network use.
 */
class ObserveCourseFilterOptionsUseCase @Inject constructor(
    private val courseRepository: ElearningCourseRepository,
    private val observeCourseIndex: ObserveCourseIndexUseCase,
) {
    operator fun invoke(account: Account?): Flow<CourseFilterOptions> {
        if (account == null) return flowOf(CourseFilterOptions.Empty)
        return combine(courseRepository.observeEnrolledCourses(account.id), observeCourseIndex(account)) { loadable, index ->
            val courses = (loadable as? Loadable.Loaded)?.value ?: return@combine CourseFilterOptions.Empty
            index.filterOptions(courses)
        }
    }
}
