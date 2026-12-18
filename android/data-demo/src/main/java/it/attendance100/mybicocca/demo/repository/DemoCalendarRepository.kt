package it.attendance100.mybicocca.demo.repository

import it.attendance100.mybicocca.core.text.SnapshotText
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.data.mapper.calendar.upcomingEvents
import it.attendance100.mybicocca.demo.DemoClock
import it.attendance100.mybicocca.demo.DemoCourse
import it.attendance100.mybicocca.demo.DemoCourses
import it.attendance100.mybicocca.demo.DemoElearning
import it.attendance100.mybicocca.demo.DemoStudent
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.EventLocation
import it.attendance100.mybicocca.domain.model.calendar.EventSource
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendar
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarCourse
import it.attendance100.mybicocca.domain.model.calendar.isAllDay
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelection
import it.attendance100.mybicocca.domain.repository.CalendarRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.LocalTime
import java.time.YearMonth
import javax.inject.Inject
import javax.inject.Singleton
import it.attendance100.mybicocca.data.mapper.calendar.toCalendarEvent

/**
 * A weekly timetable repeated across the semester, plus a handful of one-off exams, deadlines,
 * an appointment and a library seat placed around [DemoClock.now]. The open career's lessons are
 * those of the courses picked in "Gestisci corsi", and the lab slot follows the lab group chosen
 * there. The external calendars the student added get their own weekly lessons, the same lesson
 * twice where a course is in two calendars, and public exam dates where they ask for them; a
 * deadline of a course outside the careers lands in "Altre scadenze".
 */
@Singleton
class DemoCalendarRepository @Inject constructor(
    private val courseSelection: DemoCourseSelectionRepository,
    private val externalCalendars: DemoExternalCalendarRepository,
    private val mensa: DemoMensaRepository,
) : CalendarRepository {

    override fun observeMonth(accountId: AccountId, yearMonth: YearMonth): Flow<Loadable<List<CalendarEvent>>> =
        eventsBetween(accountId, yearMonth.atDay(1), yearMonth.atEndOfMonth()).map { Loadable.Loaded(it) }

    override fun observeDay(accountId: AccountId, date: LocalDate): Flow<Loadable<List<CalendarEvent>>> =
        eventsBetween(accountId, date, date).map { Loadable.Loaded(it) }

    override fun observeUpcoming(accountId: AccountId, from: LocalDate, limit: Int): Flow<Loadable<List<CalendarEvent>>> =
        eventsBetween(accountId, from, from.plusMonths(3)).map { Loadable.Loaded(upcomingEvents(it, limit)) }

    override fun observeHasOtherDeadlines(accountId: AccountId): Flow<Boolean> = flowOf(true)

    override fun observeMonthHydrated(accountId: AccountId, yearMonth: YearMonth): Flow<Boolean> = flowOf(true)

    override suspend fun isMonthFresh(accountId: AccountId, yearMonth: YearMonth, scopes: Collection<CalendarScope>): Boolean = true

    override suspend fun refreshMonth(accountId: AccountId, yearMonth: YearMonth, scopes: Collection<CalendarScope>, force: Boolean) = Unit

    override suspend fun prefetchAdjacent(accountId: AccountId, yearMonth: YearMonth, scopes: Collection<CalendarScope>) = Unit

    override suspend fun previewLessons(calendar: ExternalCalendar, from: LocalDate, to: LocalDate): List<CalendarEvent.Lesson> =
        externalCalendarLessons(calendar, from, to)

    private fun eventsBetween(accountId: AccountId, from: LocalDate, to: LocalDate): Flow<List<CalendarEvent>> {
        val careerId = DemoStudent.careerIdOf(accountId)
        val careerScope = CalendarScope.Career(careerId)
        return combine(
            courseSelection.selectionOf(careerId),
            externalCalendars.observeCalendars(accountId),
            mensa.observeTakeawayReservations(),
        ) { selection, added, orders ->
            val all = careerEvents(careerScope, from, to, selection) +
                accountEvents(from, to) +
                orders.mapNotNull { it.toCalendarEvent(CalendarScope.Account) }.filter { it.date in from..to } +
                added.flatMap { externalCalendarLessons(it, from, to) + externalCalendarExams(it, from, to) }
            all.sortedWith(compareBy({ it.date }, { !it.isAllDay }, { it.start }, { it.end }))
        }
    }

    private fun careerEvents(
        career: CalendarScope.Career,
        from: LocalDate,
        to: LocalDate,
        selection: CourseSelection,
    ): List<CalendarEvent> {
        val slots = timetable.filter { slot ->
            val selected = selection.find(slot.course.code) ?: return@filter false
            val labGroup = selected.split.labGroup
            !slot.lab || labGroup == null || labGroup == DemoCourseSelectionRepository.LAB_GROUP_A
        }
        val lessons = semesterDays(from, to).flatMap { date -> slots.filter { it.day == date.dayOfWeek }.map { it.toEvent(career, date) } }
        val today = DemoClock.now.toLocalDate()
        val exams = listOf(
            exam(career, DemoCourses.statistics, today.plusDays(8), time(9, 30), "U4-08", "U4", position = 37),
            exam(career, DemoCourses.algorithms, today.plusDays(13), time(14, 0), "U6-06", "U6", position = 12),
        )
        val deadlines = DemoElearning.allAssignments.map { assignment ->
            CalendarEvent.AssignmentDeadline(
                id = CalendarEventId.of(EventSource.DEADLINE, assignment.id.toString()),
                scope = career,
                date = assignment.due.toLocalDate(),
                start = assignment.due.toLocalTime(),
                end = assignment.due.toLocalTime(),
                title = assignment.title,
                shortLabel = assignment.course.shortLabel,
                status = EventStatus.CONFIRMED,
                activityCode = null,
                courseId = assignment.course.moodleCourseId,
                assignmentId = assignment.id,
            )
        }
        return (lessons + exams + deadlines).filter { it.date in from..to }
    }

    /** The account's own sources: a library seat, an appointment and a deadline no career claims. */
    private fun accountEvents(from: LocalDate, to: LocalDate): List<CalendarEvent> {
        val today = DemoClock.now.toLocalDate()
        return listOf(
            CalendarEvent.LibraryReservation(
                id = CalendarEventId.of(EventSource.LIBRARY, "9001"),
                scope = CalendarScope.Account,
                date = today,
                start = time(16, 0),
                end = time(18, 30),
                title = "Biblioteca Centrale",
                shortLabel = "BIB",
                location = EventLocation(room = "R 42", building = "Ed. U6 Agorà"),
                status = EventStatus.CONFIRMED,
                notes = null,
                seatName = "R 42",
            ),
            CalendarEvent.Appointment(
                id = CalendarEventId.of(EventSource.APPOINTMENT, "7001"),
                scope = CalendarScope.Account,
                date = today.plusDays(1),
                start = time(14, 0),
                end = time(14, 20),
                title = "Segreteria studenti",
                shortLabel = "SEG",
                location = EventLocation(room = "Sportello 3", building = "U17"),
                status = EventStatus.CONFIRMED,
                notes = null,
                serviceGroup = "Segreterie studenti",
                webConferenceUrl = null,
            ),
            CalendarEvent.AssignmentDeadline(
                id = CalendarEventId.of(EventSource.DEADLINE, "8801"),
                scope = CalendarScope.Account,
                date = today.plusDays(2),
                start = time(23, 59),
                end = time(23, 59),
                title = "Questionario Sicurezza in laboratorio",
                shortLabel = "SIC",
                status = EventStatus.CONFIRMED,
                activityCode = null,
                courseId = 9901,
                assignmentId = 8801,
            ),
        ).filter { it.date in from..to }
    }

    /**
     * An external calendar's lessons: the career's own lessons again for a course it shares with
     * the career, so they show once, and a weekly slot of its own for any other course.
     */
    private fun externalCalendarLessons(calendar: ExternalCalendar, from: LocalDate, to: LocalDate): List<CalendarEvent.Lesson> {
        if (!calendar.definition.include.lessons) return emptyList()
        return calendar.definition.courses.flatMap { course ->
            val shared = timetable.filter { it.course.code == course.activityCode && !it.lab }
            if (shared.isNotEmpty()) {
                semesterDays(from, to).flatMap { date -> shared.filter { it.day == date.dayOfWeek }.map { it.toEvent(calendar.scope, date) } }
            } else {
                val slot = slotOf(course)
                semesterDays(from, to).filter { it.dayOfWeek == slot.first }.map { date ->
                    CalendarEvent.Lesson(
                        id = CalendarEventId.of(EventSource.LESSON, "${course.activityCode}-$date"),
                        scope = calendar.scope,
                        date = date,
                        start = slot.second,
                        end = slot.second.plusHours(2),
                        title = SnapshotText.name(course.name),
                        shortLabel = course.name.take(3).uppercase(),
                        location = EventLocation(room = "${slot.third}-T0${course.activityCode.last()}", building = slot.third),
                        status = EventStatus.CONFIRMED,
                        notes = null,
                        activityCode = course.activityCode,
                        subjectCode = course.activityCode,
                        teachers = emptyList(),
                        cfu = null,
                    )
                }
            }
        }
    }

    /** Public exam dates of an external calendar that asks for them: two calls a course, ahead of [DemoClock.now]. */
    private fun externalCalendarExams(calendar: ExternalCalendar, from: LocalDate, to: LocalDate): List<CalendarEvent> {
        if (!calendar.definition.include.exams) return emptyList()
        val today = DemoClock.now.toLocalDate()
        return calendar.definition.courses.flatMapIndexed { index, course ->
            listOf(6L + index * 3, 27L + index * 2).mapIndexed { call, days ->
                val date = today.plusDays(days)
                CalendarEvent.PublicExam(
                    id = CalendarEventId("pubexam_${calendar.programId}_${40000 + index}_${call + 1}_1"),
                    scope = calendar.scope,
                    date = date,
                    title = SnapshotText.name(course.name),
                    shortLabel = course.name.take(3).uppercase(),
                    notes = if (call == 0) "Scritto · ore 09:00" else "Orale · ore 14:30",
                    activityCode = course.activityCode,
                    programId = calendar.programId ?: 0L,
                    activityId = 40000L + index,
                    callId = call + 1L,
                    time = if (call == 0) time(9, 0) else time(14, 30),
                    examType = if (call == 0) "Scritto" else "Orale",
                    enrolFrom = date.minusDays(25),
                    enrolTo = date.minusDays(4),
                    teachers = listOf("Rossi Anna"),
                )
            }
        }.filter { it.date in from..to }
    }

    /** A stable weekly slot for a course: its day, its start and its building. */
    private fun slotOf(course: ExternalCalendarCourse): Triple<DayOfWeek, LocalTime, String> {
        val hash = course.activityCode.hashCode() and 0x7fffffff
        val day = DayOfWeek.of(1 + hash % 5)
        val start = listOf(time(8, 30), time(11, 30), time(13, 30), time(16, 30))[hash / 5 % 4]
        val building = listOf("U7", "U9", "U2", "U14")[hash / 20 % 4]
        return Triple(day, start, building)
    }

    private fun semesterDays(from: LocalDate, to: LocalDate): List<LocalDate> =
        generateSequence(from) { it.plusDays(1) }
            .takeWhile { !it.isAfter(to) }
            .filter { !it.isBefore(SEMESTER_START) && !it.isAfter(SEMESTER_END) }
            .toList()

    private data class Slot(
        val day: DayOfWeek,
        val course: DemoCourse,
        val start: LocalTime,
        val end: LocalTime,
        val room: String,
        val building: String,
        val notes: String? = null,
        /** The slot of lab group A: students who chose group B do not see it. */
        val lab: Boolean = false,
    ) {
        fun toEvent(scope: CalendarScope, date: LocalDate) = CalendarEvent.Lesson(
            id = CalendarEventId.of(EventSource.LESSON, "${course.code}-$date-$start"),
            scope = scope,
            date = date,
            start = start,
            end = end,
            title = SnapshotText.name(course.name),
            shortLabel = course.shortLabel,
            location = EventLocation(room = room, building = building),
            status = EventStatus.CONFIRMED,
            notes = notes,
            activityCode = course.code,
            subjectCode = course.code,
            teachers = listOf(course.teacher),
            cfu = course.cfu,
        )
    }

    private val timetable = listOf(
        Slot(DayOfWeek.MONDAY, DemoCourses.algorithms, time(8, 30), time(10, 30), "U6-06", "U6"),
        Slot(DayOfWeek.MONDAY, DemoCourses.statistics, time(10, 30), time(12, 30), "U4-08", "U4"),
        Slot(DayOfWeek.MONDAY, DemoCourses.languages, time(14, 30), time(16, 30), "U1-09", "U1"),
        Slot(DayOfWeek.TUESDAY, DemoCourses.operatingSystems, time(9, 30), time(12, 30), "U14-T024", "U14"),
        Slot(DayOfWeek.TUESDAY, DemoCourses.databases, time(14, 30), time(16, 30), "U24-C2", "U24"),
        Slot(DayOfWeek.WEDNESDAY, DemoCourses.algorithms, time(10, 30), time(12, 30), "U6-06", "U6"),
        Slot(DayOfWeek.WEDNESDAY, DemoCourses.languages, time(13, 30), time(15, 30), "U1-09", "U1"),
        Slot(DayOfWeek.THURSDAY, DemoCourses.databases, time(9, 30), time(11, 30), "U24-C2", "U24"),
        Slot(DayOfWeek.THURSDAY, DemoCourses.operatingSystems, time(13, 30), time(15, 30), "LAB 713", "U7", "Laboratorio", lab = true),
        Slot(DayOfWeek.FRIDAY, DemoCourses.statistics, time(8, 30), time(10, 30), "U4-08", "U4"),
        Slot(DayOfWeek.FRIDAY, DemoCourses.algorithms, time(10, 30), time(12, 30), "U6-06", "U6", "Esercitazione"),
    )

    private fun exam(
        career: CalendarScope.Career,
        course: DemoCourse,
        date: LocalDate,
        start: LocalTime,
        room: String,
        building: String,
        position: Int,
    ) = CalendarEvent.Exam(
        id = CalendarEventId.of(EventSource.EXAM, "${course.code}-$date"),
        scope = career,
        date = date,
        start = start,
        end = start.plusHours(2),
        title = SnapshotText.name(course.name),
        shortLabel = course.shortLabel,
        location = EventLocation(room = room, building = building),
        status = EventStatus.CONFIRMED,
        notes = null,
        activityCode = course.code,
        examTypeLabel = "Scritto",
        bookingPosition = position,
        bookedAt = DemoClock.now.minusDays(9).withHour(18).withMinute(47),
        cancellableUntil = date.minusDays(3),
    )

    private companion object {
        val SEMESTER_START: LocalDate = LocalDate.of(2026, 3, 2)
        val SEMESTER_END: LocalDate = LocalDate.of(2026, 6, 26)

        fun time(hour: Int, minute: Int): LocalTime = LocalTime.of(hour, minute)
    }
}
