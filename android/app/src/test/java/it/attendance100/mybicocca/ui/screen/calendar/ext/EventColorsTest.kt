package it.attendance100.mybicocca.ui.screen.calendar.ext

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarCatalog
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarKind
import it.attendance100.mybicocca.domain.model.calendar.CalendarSettings
import it.attendance100.mybicocca.domain.model.calendar.EventSource
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.calendar.UserCalendar
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.ui.screen.calendar.state.TIMELINE_WINDOW_END_MINUTE
import it.attendance100.mybicocca.ui.screen.calendar.state.TIMELINE_WINDOW_START_MINUTE
import it.attendance100.mybicocca.ui.screen.calendar.state.layoutDay
import it.attendance100.mybicocca.ui.screen.calendar.state.timelineWindowFor
import it.attendance100.mybicocca.ui.screen.calendar.theme.LightEventPalette
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime

/** How an event's swatch and timeline placement follow its calendar and its all-day flag. */
class EventColorsTest {

    private val account = AccountId("acc-1")
    private val day = LocalDate.of(2026, 6, 18)
    private val morning = LocalDateTime.of(2026, 6, 18, 7, 0)
    private val study = CalendarId("4f1c2a9e-5d1b-4c8e-9a51-2b7d0c3e6f10")
    private val palette = LightEventPalette

    private fun lesson(title: String) = CalendarEvent.Lesson(
        id = CalendarEventId("lesson_1"),
        careerId = CareerId(1L),
        date = day,
        start = LocalTime.of(9, 0),
        end = LocalTime.of(11, 0),
        title = title,
        shortLabel = null,
        location = null,
        status = EventStatus.CONFIRMED,
        notes = null,
        activityCode = null,
        subjectCode = null,
        teachers = emptyList(),
        cfu = null,
    )

    private fun exam() = CalendarEvent.Exam(
        id = CalendarEventId("exam_1"),
        careerId = CareerId(1L),
        date = day,
        start = LocalTime.of(9, 0),
        end = LocalTime.of(11, 0),
        title = "Statistica",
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

    private fun personal(title: String, courseName: String? = null, allDay: Boolean = false) = CalendarEvent.UserEvent(
        id = CalendarEventId("user_s1_20260618"),
        careerId = CareerId(1L),
        date = day,
        start = if (allDay) LocalTime.MIN else LocalTime.of(17, 0),
        end = if (allDay) LocalTime.MAX else LocalTime.of(19, 0),
        title = title,
        shortLabel = null,
        location = null,
        status = EventStatus.CONFIRMED,
        notes = null,
        activityCode = null,
        calendarId = study,
        seriesId = "s1",
        rowId = "s1",
        occurrenceId = CalendarEventId("user_s1_20260618"),
        occurrenceDate = day,
        allDay = allDay,
        recurring = false,
        continuesBefore = false,
        continuesAfter = false,
        firstDate = day,
        lastDate = day,
        startTime = null,
        endTime = null,
        url = null,
        courseName = courseName,
    )

    private fun catalog(vararg settings: CalendarSettings) = CalendarCatalog.resolve(
        accountId = account,
        calendars = listOf(
            UserCalendar(account, study, CalendarKind.LOCAL, "Studio", null, null, null, Instant.EPOCH, Instant.EPOCH, null),
        ),
        settings = settings.toList(),
        folders = emptyList(),
    )

    @Test
    fun `a calendar's colour wins over the course hash and the source swatch`() {
        val colored = catalog(
            CalendarSettings(account, study, colorKey = CalendarColorKey.TEAL),
            CalendarSettings(account, CalendarId.system(EventSource.LESSON), colorKey = CalendarColorKey.PINK),
        )

        assertThat(palette.colorsOf(personal("Palestra"), morning, colored)).isEqualTo(palette.variants[CalendarColorKey.TEAL.poolIndex])
        assertThat(palette.colorsOf(lesson("Algoritmi"), morning, colored)).isEqualTo(palette.variants[CalendarColorKey.PINK.poolIndex])
    }

    @Test
    fun `exams stay red whatever colour their calendar was given`() {
        val colored = catalog(CalendarSettings(account, CalendarId.system(EventSource.EXAM), colorKey = CalendarColorKey.BLUE))

        assertThat(palette.colorsOf(exam(), morning, colored)).isEqualTo(palette.exam)
    }

    @Test
    fun `with no colour a personal event takes its course's colour, else hashes its title`() {
        val plain = catalog()

        assertThat(palette.colorsOf(personal("Studio", courseName = "Algoritmi"), morning, plain))
            .isEqualTo(palette.colorsOf(lesson("Algoritmi"), morning, plain))
        assertThat(palette.colorsOf(personal("Palestra"), morning, plain)).isEqualTo(palette.colorVariantFor("palestra"))
    }

    @Test
    fun `an untitled personal event hashes its series, so every day of it matches`() {
        val plain = catalog()
        val first = personal("  ", courseName = "")
        val later = first.copy(id = CalendarEventId("user_s1_20260625"), date = day.plusDays(7))

        assertThat(palette.colorsOf(first, morning, plain)).isEqualTo(palette.colorVariantFor("s1"))
        assertThat(palette.colorsOf(later, morning, plain)).isEqualTo(palette.colorsOf(first, morning, plain))
    }

    @Test
    fun `in progress overrides the calendar's colour but never marks an all-day event`() {
        val colored = catalog(CalendarSettings(account, study, colorKey = CalendarColorKey.TEAL))
        val evening = LocalDateTime.of(2026, 6, 18, 18, 0)

        assertThat(palette.colorsOf(personal("Palestra"), evening, colored)).isEqualTo(palette.inProgress)
        assertThat(palette.colorsOf(personal("Consegna", allDay = true), evening, colored))
            .isEqualTo(palette.variants[CalendarColorKey.TEAL.poolIndex])
    }

    @Test
    fun `all-day events take no place and no hours on the timeline`() {
        val allDay = personal("Consegna", allDay = true)
        val timed = lesson("Algoritmi")

        val layout = layoutDay(listOf(allDay, timed))

        assertThat(layout.items.map { it.event }).containsExactly(timed)
        assertThat(timelineWindowFor(listOf(listOf(allDay))))
            .isEqualTo(TIMELINE_WINDOW_START_MINUTE..TIMELINE_WINDOW_END_MINUTE)
        assertThat(allDay.durationMinutes()).isEqualTo(0)
        assertThat(allDay.isPointInTime).isFalse()
    }
}
