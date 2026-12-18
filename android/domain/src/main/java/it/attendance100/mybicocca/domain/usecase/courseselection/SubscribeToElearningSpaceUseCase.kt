package it.attendance100.mybicocca.domain.usecase.courseselection

import it.attendance100.mybicocca.domain.model.courseselection.CourseSession
import it.attendance100.mybicocca.domain.model.courseselection.ElearningSpace
import it.attendance100.mybicocca.domain.repository.CourseSelectionRepository
import javax.inject.Inject

/**
 * Enrols the student in an e-learning space. False when the space asks for an enrolment key or
 * Moodle refuses: the caller then opens the space's page in the browser.
 */
class SubscribeToElearningSpaceUseCase @Inject constructor(
    private val repository: CourseSelectionRepository,
) {
    suspend operator fun invoke(session: CourseSession, space: ElearningSpace): Boolean =
        repository.subscribe(session, space)
}
