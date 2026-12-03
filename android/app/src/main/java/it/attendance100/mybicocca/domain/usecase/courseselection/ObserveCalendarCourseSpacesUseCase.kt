package it.attendance100.mybicocca.domain.usecase.courseselection

import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.courseselection.CalendarCourseSpaces
import it.attendance100.mybicocca.domain.repository.CourseSelectionRepository
import it.attendance100.mybicocca.domain.repository.ElearningCourseRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import javax.inject.Inject

/**
 * Streams what resolves a calendar event to its e-learning courses: the enrolled courses, the
 * saved selection and the course editions known so far. The resolution itself is a plain lookup,
 * so the calendar can ask it for every event it draws.
 */
class ObserveCalendarCourseSpacesUseCase @Inject constructor(
    private val elearningRepository: ElearningCourseRepository,
    private val courseSelectionRepository: CourseSelectionRepository,
) {
    operator fun invoke(accountId: AccountId, careerId: CareerId): Flow<CalendarCourseSpaces> = combine(
        elearningRepository.observeEnrolledCourses(accountId),
        courseSelectionRepository.observeSelection(accountId, careerId),
        courseSelectionRepository.observeEditions(careerId),
    ) { enrolled, selection, editions ->
        CalendarCourseSpaces(enrolled.valueOrNull().orEmpty(), selection, editions)
    }
}
