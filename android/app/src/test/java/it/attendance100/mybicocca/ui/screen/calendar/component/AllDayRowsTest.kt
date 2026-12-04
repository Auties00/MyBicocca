package it.attendance100.mybicocca.ui.screen.calendar.component

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.career.CareerId
import org.junit.Test
import java.time.LocalDate
import java.time.LocalTime

/** How the all-day strip lines up an event over several days across its columns. */
class AllDayRowsTest {

    private val monday = LocalDate.of(2026, 12, 7)
    private val days = (0L..2L).map(monday::plusDays)

    /** The day [date] of all-day event [series], which runs from [first] to [last]. */
    private fun piece(series: String, date: LocalDate, first: LocalDate, last: LocalDate): CalendarEvent.UserEvent {
        val occurrence = CalendarEventId("user_${series}_${first.toString().replace("-", "")}")
        return CalendarEvent.UserEvent(
            id = if (date == first) occurrence else CalendarEventId("${occurrence.value}_${date.toString().replace("-", "")}"),
            careerId = CareerId(1L),
            date = date,
            start = LocalTime.MIN,
            end = LocalTime.MAX,
            title = series,
            shortLabel = null,
            location = null,
            status = EventStatus.CONFIRMED,
            notes = null,
            activityCode = null,
            calendarId = CalendarId("4f1c2a9e-5d1b-4c8e-9a51-2b7d0c3e6f10"),
            seriesId = series,
            rowId = series,
            occurrenceId = occurrence,
            occurrenceDate = first,
            allDay = true,
            recurring = false,
            continuesBefore = date > first,
            continuesAfter = date < last,
            firstDate = first,
            lastDate = last,
            startTime = null,
            endTime = null,
            url = null,
            courseName = null,
        )
    }

    @Test
    fun `an event over several days keeps its line when a shorter one sorts before it`() {
        val wednesday = monday.plusDays(2)
        val tuesday = monday.plusDays(1)
        val long = days.map { piece("b-long", it, monday, wednesday) }
        val short = piece("a-short", tuesday, tuesday, tuesday)
        // The order the repository hands out: by piece id within a day.
        val eventsByDay = mapOf(
            monday to listOf(long[0]),
            tuesday to listOf(short, long[1]),
            wednesday to listOf(long[2]),
        )

        val rows = allDayRows(days, eventsByDay)

        assertThat(rows.map { column -> column.map { it?.title } }).containsExactly(
            listOf("b-long"),
            listOf("b-long", "a-short"),
            listOf("b-long"),
        ).inOrder()
        assertThat(allDayLines(days, eventsByDay)).isEqualTo(2)
    }

    @Test
    fun `a line freed above a continuing event stays empty`() {
        val sunday = monday.minusDays(1)
        val tuesday = monday.plusDays(1)
        val earlier = piece("earlier", monday, sunday, monday)
        val later = (0L..1L).map { piece("later", monday.plusDays(it), monday, tuesday) }
        val eventsByDay = mapOf(monday to listOf(later[0], earlier), tuesday to listOf(later[1]))

        val rows = allDayRows(days, eventsByDay)

        assertThat(rows.map { column -> column.map { it?.title } }).containsExactly(
            listOf("earlier", "later"),
            listOf(null, "later"),
            emptyList<String?>(),
        ).inOrder()
    }
}
