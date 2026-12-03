package it.attendance100.mybicocca.domain.usecase.courseselection

import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.courseselection.CourseCatalog
import it.attendance100.mybicocca.domain.model.courseselection.CourseSession
import it.attendance100.mybicocca.domain.repository.CourseSelectionRepository
import javax.inject.Inject

/**
 * Loads the courses of a career with the splits each offers: what the Courses step and the
 * calendar's "Manage courses" list. [force] reads everything again instead of what is cached.
 */
class GetCourseCatalogUseCase @Inject constructor(
    private val repository: CourseSelectionRepository,
) {
    suspend operator fun invoke(session: CourseSession, career: Career, force: Boolean = false): CourseCatalog =
        repository.getCatalog(session, career, force)
}
