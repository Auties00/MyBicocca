package it.attendance100.mybicocca.ui.screen.calendar.component

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import org.junit.Test
import java.time.LocalDate

/** How the all-day strip lines up the exam dates of a few days. */
class AllDayRowsTest {

    private val monday = LocalDate.of(2026, 12, 7)
    private val days = (0L..2L).map(monday::plusDays)

    private fun examDate(id: String, date: LocalDate) = CalendarEvent.PublicExam(
        id = CalendarEventId(id),
        scope = CalendarScope.External("f1"),
        date = date,
        title = id,
        shortLabel = null,
        notes = null,
        activityCode = null,
        programId = 1,
        activityId = 2,
        callId = 3,
        time = null,
        examType = null,
        enrolFrom = null,
        enrolTo = null,
        teachers = emptyList(),
    )

    @Test
    fun `each day lists its exam dates from the top, as many lines as the busiest day`() {
        val a = examDate("a", monday)
        val b = examDate("b", monday)
        val c = examDate("c", monday.plusDays(2))

        val rows = allDayRows(days, mapOf(monday to listOf(a, b), monday.plusDays(2) to listOf(c)))

        assertThat(rows[0]).containsExactly(a, b).inOrder()
        assertThat(rows[1]).isEmpty()
        assertThat(rows[2]).containsExactly(c)
    }
}
