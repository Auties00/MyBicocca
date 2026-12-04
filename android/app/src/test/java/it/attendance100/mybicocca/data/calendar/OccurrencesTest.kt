package it.attendance100.mybicocca.data.calendar

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.UserEventSeries
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime

class OccurrencesTest {

    private val day = LocalDate.of(2026, 10, 5)

    private fun series(
        id: String = "a1b2",
        startDate: LocalDate = day,
        endDate: LocalDate = startDate,
        allDay: Boolean = false,
        start: LocalTime? = LocalTime.of(9, 0),
        end: LocalTime? = LocalTime.of(11, 0),
        rrule: String? = null,
        exDates: List<LocalDate> = emptyList(),
        seriesId: String? = null,
        recurrenceDate: LocalDate? = null,
        deletedAt: Instant? = null,
    ) = UserEventSeries(
        accountId = AccountId("account"),
        id = id,
        calendarId = CalendarId("calendar"),
        uid = UserEventSeries.uidFor(seriesId ?: id),
        title = "Studio",
        startDate = startDate,
        endDate = endDate,
        allDay = allDay,
        startTime = if (allDay) null else start,
        endTime = if (allDay) null else end,
        rrule = rrule,
        exDates = exDates,
        seriesId = seriesId,
        recurrenceDate = recurrenceDate,
        createdAt = Instant.EPOCH,
        updatedAt = Instant.EPOCH,
        deletedAt = deletedAt,
    )

    @Test
    fun `an occurrence id names the series and its day, and survives the event starting to repeat`() {
        val oneOff = Occurrences.of(listOf(series()), day, day).single()
        val repeating = Occurrences.of(listOf(series(rrule = "FREQ=WEEKLY")), day, day).single()
        assertThat(oneOff.eventId.value).isEqualTo("user_a1b2_20261005")
        assertThat(repeating.eventId).isEqualTo(oneOff.eventId)
        assertThat(oneOff.recurring).isFalse()
        assertThat(repeating.recurring).isTrue()
    }

    @Test
    fun `a changed occurrence replaces its day and keeps the series' id for it`() {
        val master = series(rrule = "FREQ=WEEKLY;COUNT=3")
        val moved = series(
            id = "c3d4",
            startDate = day.plusDays(8),
            seriesId = master.id,
            recurrenceDate = day.plusDays(7),
            start = LocalTime.of(16, 0),
            end = LocalTime.of(18, 0),
        )
        val occurrences = Occurrences.of(listOf(master, moved), day, day.plusDays(30))
        assertThat(occurrences.map { it.startDate }).containsExactly(day, day.plusDays(8), day.plusDays(14)).inOrder()
        assertThat(occurrences[1].eventId.value).isEqualTo("user_a1b2_20261012")
        assertThat(occurrences[1].series).isEqualTo(moved)
        assertThat(occurrences[1].recurring).isTrue()
    }

    @Test
    fun `deleted rows have no occurrences`() {
        assertThat(Occurrences.of(listOf(series(deletedAt = Instant.EPOCH)), day, day)).isEmpty()
    }

    @Test
    fun `a timed event over several days fills the days between`() {
        val pieces = Occurrences.of(
            listOf(series(endDate = day.plusDays(2), start = LocalTime.of(22, 0), end = LocalTime.of(2, 0))),
            day,
            day.plusDays(5),
        ).single().pieces()
        assertThat(pieces.map { Triple(it.date, it.start, it.end) }).containsExactly(
            Triple(day, LocalTime.of(22, 0), LocalTime.MAX),
            Triple(day.plusDays(1), LocalTime.MIN, LocalTime.MAX),
            Triple(day.plusDays(2), LocalTime.MIN, LocalTime.of(2, 0)),
        ).inOrder()
        assertThat(pieces.map { it.allDay }).containsExactly(false, true, false).inOrder()
        assertThat(pieces.map { it.continuesBefore }).containsExactly(false, true, true).inOrder()
        assertThat(pieces.map { it.continuesAfter }).containsExactly(true, true, false).inOrder()
    }

    @Test
    fun `an event ending at midnight has no piece on the next day`() {
        val pieces = Occurrences.of(
            listOf(series(endDate = day.plusDays(1), start = LocalTime.of(21, 0), end = LocalTime.MIDNIGHT)),
            day,
            day.plusDays(1),
        ).single().pieces()
        assertThat(pieces).hasSize(1)
        assertThat(pieces.single().end).isEqualTo(LocalTime.MAX)
        assertThat(pieces.single().continuesAfter).isFalse()
    }

    @Test
    fun `an all-day event is a full piece per day, and pieces outside the range are dropped`() {
        val pieces = Occurrences.pieces(
            listOf(series(startDate = day, endDate = day.plusDays(4), allDay = true)),
            day.plusDays(1),
            day.plusDays(2),
        )
        assertThat(pieces.map { it.date }).containsExactly(day.plusDays(1), day.plusDays(2)).inOrder()
        assertThat(pieces.all { it.allDay }).isTrue()
    }

    @Test
    fun `a point in time stays one piece`() {
        val piece = Occurrences.pieces(listOf(series(start = LocalTime.of(23, 59), end = LocalTime.of(23, 59))), day, day).single()
        assertThat(piece.start).isEqualTo(piece.end)
        assertThat(piece.allDay).isFalse()
    }
}
