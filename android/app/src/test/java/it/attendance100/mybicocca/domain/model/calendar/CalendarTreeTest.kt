package it.attendance100.mybicocca.domain.model.calendar

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime

class CalendarTreeTest {

    private val account = AccountId("acc")
    private val open = career(2, "INFORMATICA", 2026, CareerStatus.ACTIVE, "LM")
    private val closed = career(1, "INFORMATICA", 2023, CareerStatus.OTHER, "L2")
    private val friend = ExternalCalendar(
        accountId = account,
        id = "f1",
        kind = ExternalCalendarKind.IMPORTED,
        definition = ExternalCalendarDefinition(
            name = "Lezioni di Giulia",
            academicYear = 2026,
            programmeCode = "E4102B",
            include = ExternalCalendarInclude(lessons = true, exams = false),
            courses = listOf(ExternalCalendarCourse("E4102B064", "Statistica Sociale", 2026, 2)),
        ),
        programId = null,
        departmentCode = null,
        programmeName = null,
        sortOrder = 0,
        createdAt = Instant.EPOCH,
        updatedAt = Instant.EPOCH,
    )

    private fun career(id: Long, name: String, year: Int, status: CareerStatus, type: String) = Career(
        id = CareerId(id),
        enrollmentTraitId = id,
        programId = id,
        easyStaffProgramCode = null,
        academicYearEnrollmentId = 0,
        studentNumber = "1",
        description = name,
        academicYear = year,
        status = status,
        courseTypeCode = type,
    )

    private fun tree(settings: List<CalendarSettings> = emptyList()) =
        CalendarTree.build("Marco Rossi", listOf(closed, open), listOf(friend), settings, hasOtherDeadlines = false)

    private fun lesson(id: String, scope: CalendarScope) = CalendarEvent.Lesson(
        id = CalendarEventId(id),
        scope = scope,
        date = LocalDate.of(2026, 12, 7),
        start = LocalTime.of(10, 30),
        end = LocalTime.of(12, 30),
        title = "Basi di Dati",
        shortLabel = null,
        location = null,
        status = EventStatus.CONFIRMED,
        notes = null,
        activityCode = null,
        subjectCode = null,
        teachers = emptyList(),
        cfu = null,
    )

    @Test
    fun `careers list open first, a closed one hidden and folded away`() {
        val tree = tree()
        assertThat(tree.account.careers.map { it.name }).containsExactly("Informatica LM", "Informatica L").inOrder()
        val closedGroup = tree.account.careers.last()
        assertThat(closedGroup.collapsed).isTrue()
        assertThat(closedGroup.visibility).isEqualTo(CalendarGroupVisibility.NONE)
        assertThat(tree.account.careers.first().visibility).isEqualTo(CalendarGroupVisibility.ALL)
        assertThat(tree.account.totalVisibility).isEqualTo(CalendarGroupVisibility.SOME)
    }

    @Test
    fun `an external calendar lists only the sources it includes`() {
        assertThat(tree().externalCalendars.single().layers.map { it.source }).containsExactly(EventSource.LESSON)
    }

    @Test
    fun `a lesson in two shown calendars shows once, in the first group`() {
        val tree = tree()
        val inCareer = lesson("lesson_1", CalendarScope.Career(open.id))
        val inExternal = lesson("lesson_1", friend.scope)
        assertThat(tree.visible(listOf(inExternal, inCareer))).containsExactly(inCareer)
    }

    @Test
    fun `a hidden source leaves its events out and the other calendar shows them`() {
        val careerLessons = CalendarId.of(CalendarScope.Career(open.id), EventSource.LESSON)
        val tree = tree(listOf(CalendarSettings(account, careerLessons.value, visible = false)))
        val inCareer = lesson("lesson_1", CalendarScope.Career(open.id))
        val inExternal = lesson("lesson_1", friend.scope)
        assertThat(tree.visible(listOf(inCareer, inExternal))).containsExactly(inExternal)
    }

    @Test
    fun `a closed career shown by the student shows its events`() {
        val ids = CalendarTree.build("M", listOf(closed), emptyList(), emptyList(), false).account.careers.single().layers.map { it.id }
        val tree = CalendarTree.build("M", listOf(closed), emptyList(), ids.map { CalendarSettings(account, it.value, visible = true) }, false)
        val event = lesson("lesson_9", CalendarScope.Career(closed.id))
        assertThat(tree.visible(listOf(event))).containsExactly(event)
    }

    @Test
    fun `a booked exam date is left to the booking`() {
        val scope = CalendarScope.Career(open.id)
        val booking = CalendarEvent.Exam(
            id = CalendarEventId.ofBooking(10161, 37801, 3),
            scope = scope,
            date = LocalDate.of(2027, 1, 19),
            start = LocalTime.of(9, 0),
            end = LocalTime.of(11, 0),
            title = "Analisi",
            shortLabel = null,
            location = null,
            status = EventStatus.CONFIRMED,
            notes = null,
            activityCode = null,
            examTypeLabel = null,
            bookingPosition = null,
            bookedAt = null,
            cancellableUntil = null,
        )
        val external = friend.copy(definition = friend.definition.copy(include = ExternalCalendarInclude(lessons = true, exams = true)))
        val tree = CalendarTree.build("M", listOf(open), listOf(external), emptyList(), false)
        fun date(call: Long) = CalendarEvent.PublicExam(
            id = CalendarEventId("pubexam_10161_37801_${call}_1"),
            scope = external.scope,
            date = LocalDate.of(2027, 1, 19),
            title = "Analisi",
            shortLabel = null,
            notes = null,
            activityCode = "E3101Q113",
            programId = 10161,
            activityId = 37801,
            callId = call,
            time = LocalTime.of(9, 0),
            examType = "Scritto",
            enrolFrom = null,
            enrolTo = null,
            teachers = emptyList(),
        )
        assertThat(tree.visible(listOf(booking, date(3), date(4)))).containsExactly(booking, date(4))
    }
}
