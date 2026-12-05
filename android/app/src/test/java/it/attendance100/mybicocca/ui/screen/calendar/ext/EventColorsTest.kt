package it.attendance100.mybicocca.ui.screen.calendar.ext

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.CalendarSettings
import it.attendance100.mybicocca.domain.model.calendar.CalendarTree
import it.attendance100.mybicocca.domain.model.calendar.EventSource
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.ui.screen.calendar.state.TIMELINE_WINDOW_END_MINUTE
import it.attendance100.mybicocca.ui.screen.calendar.state.TIMELINE_WINDOW_START_MINUTE
import it.attendance100.mybicocca.ui.screen.calendar.state.layoutDay
import it.attendance100.mybicocca.ui.screen.calendar.state.timelineWindowFor
import it.attendance100.mybicocca.ui.screen.calendar.theme.LightEventPalette
import org.junit.Test
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime

/** How an event's swatch and timeline placement follow its folder's source and its all-day flag. */
class EventColorsTest {

    private val account = AccountId("acc-1")
    private val day = LocalDate.of(2026, 6, 18)
    private val morning = LocalDateTime.of(2026, 6, 18, 7, 0)
    private val palette = LightEventPalette
    private val career = Career(CareerId(1L), 1L, 1L, null, 0L, "1", "INFORMATICA", 2025, CareerStatus.ACTIVE, courseTypeCode = "L2")
    private val scope = CalendarScope.Career(career.id)

    private fun lesson(title: String) = CalendarEvent.Lesson(
        id = CalendarEventId("lesson_1"),
        scope = scope,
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
        scope = scope,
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

    private fun examDate() = CalendarEvent.PublicExam(
        id = CalendarEventId("pubexam_1_2_3_1"),
        scope = scope,
        date = day,
        title = "Statistica",
        shortLabel = null,
        notes = null,
        activityCode = null,
        programId = 1,
        activityId = 2,
        callId = 3,
        time = LocalTime.of(9, 0),
        examType = "Scritto",
        enrolFrom = null,
        enrolTo = null,
        teachers = emptyList(),
    )

    private fun tree(vararg settings: CalendarSettings) = CalendarTree.build("M", listOf(career), emptyList(), settings.toList(), false)

    @Test
    fun `a source's colour wins over the course hash`() {
        val colored = tree(CalendarSettings(account, CalendarId.of(scope, EventSource.LESSON).value, colorKey = CalendarColorKey.PINK))

        assertThat(palette.colorsOf(lesson("Algoritmi"), morning, colored)).isEqualTo(palette.variants[CalendarColorKey.PINK.poolIndex])
        assertThat(palette.colorsOf(lesson("Algoritmi"), morning, tree())).isEqualTo(palette.colorVariantFor("algoritmi"))
    }

    @Test
    fun `exams and exam dates stay red whatever colour their source was given`() {
        val colored = tree(CalendarSettings(account, CalendarId.of(scope, EventSource.EXAM).value, colorKey = CalendarColorKey.BLUE))

        assertThat(palette.colorsOf(exam(), morning, colored)).isEqualTo(palette.exam)
        assertThat(palette.colorsOf(examDate(), morning, colored)).isEqualTo(palette.exam)
    }

    @Test
    fun `an exam date fills its day and is never in progress`() {
        val allDay = examDate()
        val timed = lesson("Algoritmi")
        val atNine = LocalDateTime.of(2026, 6, 18, 9, 30)

        assertThat(palette.colorsOf(allDay, atNine, tree())).isEqualTo(palette.exam)
        val layout = layoutDay(listOf(allDay, timed))
        assertThat(layout.items.map { it.event }).containsExactly(timed)
        assertThat(timelineWindowFor(listOf(listOf(allDay))))
            .isEqualTo(TIMELINE_WINDOW_START_MINUTE..TIMELINE_WINDOW_END_MINUTE)
        assertThat(allDay.durationMinutes()).isEqualTo(0)
        assertThat(allDay.isPointInTime).isFalse()
    }
}
