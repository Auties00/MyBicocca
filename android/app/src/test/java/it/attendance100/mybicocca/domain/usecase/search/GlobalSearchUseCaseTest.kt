package it.attendance100.mybicocca.domain.usecase.search

import com.google.common.truth.Truth.assertThat
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.domain.model.transcript.TranscriptRow
import it.attendance100.mybicocca.domain.model.transcript.TranscriptRowState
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

/** How calendar events and transcript rows show among the search results. */
class GlobalSearchUseCaseTest {

    private val account = AccountId("acc-1")
    private val career = CareerId(1L)
    private val today = LocalDate.of(2026, 12, 4)

    private fun career(id: Long, description: String, type: String, enrolled: Int) = Career(
        id = CareerId(id),
        enrollmentTraitId = id * 10,
        programId = id * 100,
        easyStaffProgramCode = null,
        academicYearEnrollmentId = enrolled.toLong(),
        studentNumber = "900",
        description = description,
        academicYear = enrolled,
        status = CareerStatus.ACTIVE,
        courseTypeCode = type,
    )

    private val bachelor = career(1, "INFORMATICA", "L2", 2023)
    private val master = career(2, "INFORMATICA", "LM", 2026)

    private fun row(careerId: CareerId, id: Long, code: String, name: String) = TranscriptRow(
        id = id,
        careerId = careerId,
        activityCode = code,
        activityName = name,
        courseYear = 1,
        credits = 6f,
        state = TranscriptRowState.Planned,
        grade = null,
        cumLaude = false,
        examDate = null,
        academicYear = null,
        inStudyPlan = true,
        examType = null,
        bookableCallsCount = 0,
    )

    private fun search(
        events: List<CalendarEvent>,
        rows: Map<CareerId, List<TranscriptRow>> = emptyMap(),
    ): GlobalSearchUseCase {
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
        val transcript = mockk<TranscriptRepository> {
            every { observeRows(any()) } returns flowOf(Loadable.Loaded(emptyList()))
            rows.forEach { (careerId, own) -> every { observeRows(careerId) } returns flowOf(Loadable.Loaded(own)) }
        }
        val assignments = mockk<ElearningAssignmentRepository> { every { observeAllForAccount(any()) } returns flowOf(emptyList()) }
        val quizzes = mockk<ElearningQuizRepository> { every { observeAllForAccount(any()) } returns flowOf(emptyList()) }
        val history = mockk<SearchHistoryRepository> { every { observeHistory(any()) } returns flowOf(emptyList()) }
        return GlobalSearchUseCase(destinations, actions, courses, calendar, map, transcript, assignments, quizzes, history)
    }

    private fun lesson(id: String, date: LocalDate) = CalendarEvent.Lesson(
        id = CalendarEventId(id),
        scope = CalendarScope.Career(career),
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

    private fun examDate(date: LocalDate) = CalendarEvent.PublicExam(
        id = CalendarEventId("pubexam_1_2_3_1"),
        scope = CalendarScope.External("f1"),
        date = date,
        title = "Analisi Matematica I",
        shortLabel = null,
        notes = null,
        activityCode = null,
        programId = 1,
        activityId = 2,
        callId = 3,
        time = null,
        examType = "Scritto",
        enrolFrom = null,
        enrolTo = null,
        teachers = emptyList(),
    )

    @Test
    fun `an exam date named like a course leaves the course's next lesson in the results`() = runTest {
        val events = listOf(lesson("lesson_2", today.plusDays(1)), lesson("lesson_3", today.plusDays(2)), examDate(today))

        val results = search(events)(flowOf("analisi"), account, listOf(bachelor)).first()

        val entries = results.filterIsInstance<SearchResult.CalendarEntry>().map { it.eventId.value }
        assertThat(entries).containsExactly("lesson_2", "pubexam_1_2_3_1")
    }

    @Test
    fun `transcript rows of every open career are found, each named after its career`() = runTest {
        // The same row id in two careers is two different rows.
        val rows = mapOf(
            bachelor.id to listOf(row(bachelor.id, 7, "E3101Q109", "Basi di dati")),
            master.id to listOf(row(master.id, 7, "F1802Q101", "Basi di dati avanzate")),
        )

        val results = search(emptyList(), rows)(flowOf("basi di dati"), account, listOf(master, bachelor)).first()

        val entries = results.filterIsInstance<SearchResult.TranscriptEntry>()
        assertThat(entries.map { it.careerName to it.activityCode })
            .containsExactly("Informatica LM" to "F1802Q101", "Informatica L" to "E3101Q109")
        assertThat(entries.map { it.key }.toSet()).hasSize(2)
    }

    @Test
    fun `with one career the rows carry no career name`() = runTest {
        val rows = mapOf(bachelor.id to listOf(row(bachelor.id, 7, "E3101Q109", "Basi di dati")))

        val results = search(emptyList(), rows)(flowOf("basi"), account, listOf(bachelor)).first()

        assertThat(results.filterIsInstance<SearchResult.TranscriptEntry>().single().careerName).isNull()
    }
}
