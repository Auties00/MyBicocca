package it.attendance100.mybicocca.ui.screen.calendar.component

import androidx.compose.runtime.Immutable
import androidx.compose.runtime.compositionLocalOf
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.elearning.course.EnrolledCourse

/**
 * What an event expanded in place (the month agenda's [AgendaRow][it.attendance100.mybicocca.ui.screen.calendar.subscreen.monthAgenda.AgendaRow])
 * needs from the calendar tab: the e-learning courses it links to, the routes its actions open and
 * the live seat totals of exams. The calendar screen provides the same ones it gives the month
 * agenda, so a stack's list expands its events exactly as the month view does.
 */
@Immutable
class EventDetailActions(
    val elearningCoursesFor: (CalendarEvent) -> List<EnrolledCourse> = { emptyList() },
    val onOpenCourse: (CourseId) -> Unit = {},
    val onPickCourseSpace: (CalendarEvent) -> Unit = {},
    val onOpenAssignment: (assignmentId: Int, courseId: Int) -> Unit = { _, _ -> },
    val onOpenReservation: (CalendarEvent) -> Unit = {},
    val examBookingTotals: Map<CalendarEventId, Int> = emptyMap(),
    val onExamEventShown: (CalendarEvent.Exam) -> Unit = {},
) {
    /**
     * The same actions, those that leave for another screen (a course, an assignment, a booking)
     * running [before] first: a list closing before it navigates away. Choosing a course space opens
     * its picker over the list and works in place, as in the month agenda.
     */
    fun after(before: () -> Unit): EventDetailActions = EventDetailActions(
        elearningCoursesFor = elearningCoursesFor,
        onOpenCourse = { before(); onOpenCourse(it) },
        onPickCourseSpace = onPickCourseSpace,
        onOpenAssignment = { assignment, course -> before(); onOpenAssignment(assignment, course) },
        onOpenReservation = { before(); onOpenReservation(it) },
        examBookingTotals = examBookingTotals,
        onExamEventShown = onExamEventShown,
    )
}

/** The calendar tab's [EventDetailActions]; previews and tests get inert defaults. */
val LocalEventDetailActions = compositionLocalOf { EventDetailActions() }
