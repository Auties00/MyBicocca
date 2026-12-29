package it.attendance100.mybicocca.ui.screen.calendar.component

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import org.junit.Test
import java.time.LocalDate
import java.time.LocalTime

/** How a stack's list hands an expanded event's actions on: closing itself before leaving, not before a picker. */
class EventDetailActionsTest {

    private val lesson = CalendarEvent.Lesson(
        id = CalendarEventId("l1"),
        scope = CalendarScope.External("f1"),
        date = LocalDate.of(2026, 6, 15),
        start = LocalTime.of(8, 30),
        end = LocalTime.of(10, 30),
        title = "Algoritmi",
        shortLabel = null,
        location = null,
        status = EventStatus.CONFIRMED,
        notes = null,
        activityCode = "E3101Q123",
        subjectCode = null,
        teachers = emptyList(),
        cfu = null,
    )

    @Test
    fun `an action that leaves for another screen closes the list first, the course space picker does not`() {
        val calls = mutableListOf<String>()
        val actions = EventDetailActions(
            onOpenCourse = { calls += "course" },
            onPickCourseSpace = { calls += "space" },
            onOpenAssignment = { _, _ -> calls += "assignment" },
            onOpenReservation = { calls += "reservation" },
        ).after { calls += "close" }

        actions.onOpenCourse(CourseId(1))
        actions.onPickCourseSpace(lesson)
        actions.onOpenAssignment(2, 3)
        actions.onOpenReservation(lesson)

        assertThat(calls).containsExactly(
            "close", "course", "space", "close", "assignment", "close", "reservation",
        ).inOrder()
    }
}
