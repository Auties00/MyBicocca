package it.attendance100.mybicocca.domain.usecase.courseselection

import it.attendance100.mybicocca.domain.repository.CourseSelectionRepository
import javax.inject.Inject

/**
 * Lets go of what was opened to read the courses of a sign-in that is not saved yet: called when
 * onboarding saves the account, or is left.
 */
class ReleaseStagedCourseSessionUseCase @Inject constructor(
    private val repository: CourseSelectionRepository,
) {
    suspend operator fun invoke() = repository.releaseStagedSession()
}
