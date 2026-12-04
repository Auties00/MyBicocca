package it.attendance100.mybicocca.domain.usecase.search

import com.google.common.truth.Truth.assertThat
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.search.SearchResult
import it.attendance100.mybicocca.domain.repository.CalendarRepository
import it.attendance100.mybicocca.domain.repository.ElearningAssignmentRepository
import it.attendance100.mybicocca.domain.repository.ElearningCourseRepository
import it.attendance100.mybicocca.domain.repository.ElearningQuizRepository
import it.attendance100.mybicocca.domain.repository.MapRepository
import it.attendance100.mybicocca.domain.repository.SearchHistoryRepository
import it.attendance100.mybicocca.domain.repository.TranscriptRepository
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.time.LocalDate
import java.time.LocalTime

/** How calendar events show among the search results. */
class GlobalSearchUseCaseTest {

    private val account = AccountId("acc-1")
    private val career = CareerId(1L)
    private val today = LocalDate.of(2026, 12, 4)

    private fun search(events: List<CalendarEvent>): GlobalSearchUseCase {
        val actions = mockk<SearchActionsUseCase>()
        every { actions(any()) } returns emptyList()
        val destinations = mockk<SearchDestinationsUseCase>()
        every { destinations(any()) } returns emptyList()
        val courses = mockk<ElearningCourseRepository> { every { observeEnrolledCourses(any()) } returns flowOf(Loadable.Loaded(emptyList())) }
        val calendar = mockk<CalendarRepository> { every { observeUpcoming(any(), any(), any()) } returns flowOf(Loadable.Loaded(events)) }
        val map = mockk<MapRepository> {
            every { observeBuildings() } returns flowOf(Loadable.Loaded(emptyList()))
            every { observeAllRooms() } returns flowOf(emptyList())
        }
        val transcript = mockk<TranscriptRepository> { every { observeRows(any()) } returns flowOf(Loadable.Loaded(emptyList())) }
        val assignments = mockk<ElearningAssignmentRepository> { every { observeAllForAccount(any()) } returns flowOf(emptyList()) }
        val quizzes = mockk<ElearningQuizRepository> { every { observeAllForAccount(any()) } returns flowOf(emptyList()) }
        val history = mockk<SearchHistoryRepository> { every { observeHistory(any()) } returns flowOf(emptyList()) }
        return GlobalSearchUseCase(destinations, actions, courses, calendar, map, transcript, assignments, quizzes, history)
    }

    private fun lesson(id: String, date: LocalDate) = CalendarEvent.Lesson(
        id = CalendarEventId(id),
        careerId = career,
        date = date,
        start = LocalTime.of(9, 30),
        end = LocalTime.of(11, 30),
        title = "Analisi Matematica I",
        shortLabel = null,
        location = null,
        status = EventStatus.CONFIRMED,
        notes = null,
        activityCode = null,
        subjectCode = null,
        teachers = emptyList(),
        cfu = null,
    )

    private fun studySession(date: LocalDate): CalendarEvent.UserEvent {
        val id = CalendarEventId("user_study_${date.toString().replace("-", "")}")
        return CalendarEvent.UserEvent(
            id = id,
            careerId = career,
            date = date,
            start = LocalTime.of(18, 0),
            end = LocalTime.of(19, 0),
            title = "Analisi Matematica I",
            shortLabel = null,
            location = null,
            status = EventStatus.CONFIRMED,
            notes = null,
            activityCode = null,
            calendarId = CalendarId("4f1c2a9e-5d1b-4c8e-9a51-2b7d0c3e6f10"),
            seriesId = "study",
            rowId = "study",
            occurrenceId = id,
            occurrenceDate = date,
            allDay = false,
            recurring = false,
            continuesBefore = false,
            continuesAfter = false,
            firstDate = date,
            lastDate = date,
            startTime = LocalTime.of(18, 0),
            endTime = LocalTime.of(19, 0),
            url = null,
            courseName = null,
        )
    }

    @Test
    fun `a personal event named like a course leaves the course's next lesson in the results`() = runTest {
        val events = listOf(lesson("lesson_2", today.plusDays(1)), lesson("lesson_3", today.plusDays(2)), studySession(today))

        val results = search(events)(flowOf("analisi"), account, career).first()

        val entries = results.filterIsInstance<SearchResult.CalendarEntry>().map { it.eventId.value }
        assertThat(entries).containsExactly("lesson_2", "user_study_20261204")
    }
}
