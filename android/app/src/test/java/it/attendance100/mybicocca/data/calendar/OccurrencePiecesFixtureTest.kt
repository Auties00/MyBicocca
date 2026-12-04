package it.attendance100.mybicocca.data.calendar

import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.UserEventSeries
import it.attendance100.mybicocca.testing.Fixtures
import kotlinx.serialization.Serializable
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime

/** Day pieces against `calendar/recurrence/occurrence-pieces.json`, shared with the web app. */
class OccurrencePiecesFixtureTest {

    @Serializable
    private data class Row(
        val id: String,
        val calendarId: String,
        val uid: String,
        val title: String,
        val startDate: String,
        val endDate: String,
        val allDay: Boolean,
        val startTime: String? = null,
        val endTime: String? = null,
        val rrule: String? = null,
        val exDates: List<String> = emptyList(),
        val seriesId: String? = null,
        val recurrenceDate: String? = null,
        val createdAt: String,
        val updatedAt: String,
        val deletedAt: String? = null,
    )

    @Serializable
    private data class Piece(
        val id: String,
        val occurrenceId: String,
        val date: String,
        val start: String,
        val end: String,
        val allDay: Boolean,
        val recurring: Boolean,
        val continuesBefore: Boolean,
        val continuesAfter: Boolean,
    )

    @Serializable
    private data class Case(val name: String, val rows: List<Row>, val rangeStart: String, val rangeEnd: String, val expected: List<Piece>)

    @Serializable
    private data class Cases(val cases: List<Case>)

    private val cases = Fixtures.decode<Cases>("calendar/recurrence/occurrence-pieces.json").cases

    @Test
    fun `each case cuts into the same pieces, with the same ids`() {
        assertThat(cases).isNotEmpty()
        for (case in cases) {
            val rows = case.rows.map { it.toSeries() }
            val pieces = Occurrences.pieces(rows, LocalDate.parse(case.rangeStart), LocalDate.parse(case.rangeEnd)).map {
                Piece(
                    id = it.id.value,
                    occurrenceId = it.occurrence.eventId.value,
                    date = it.date.toString(),
                    start = clock(it.start),
                    end = clock(it.end),
                    allDay = it.allDay,
                    recurring = it.occurrence.recurring,
                    continuesBefore = it.continuesBefore,
                    continuesAfter = it.continuesAfter,
                )
            }
            assertWithMessage(case.name).that(pieces).isEqualTo(case.expected)
        }
    }

    private fun clock(time: LocalTime) = if (time == LocalTime.MAX) "24:00" else CalendarFormats.formatTime(time)

    private fun Row.toSeries() = UserEventSeries(
        accountId = AccountId("account"),
        id = id,
        calendarId = CalendarId(calendarId),
        uid = uid,
        title = title,
        startDate = LocalDate.parse(startDate),
        endDate = LocalDate.parse(endDate),
        allDay = allDay,
        startTime = CalendarFormats.parseTime(startTime),
        endTime = CalendarFormats.parseTime(endTime),
        rrule = rrule,
        exDates = exDates.map(LocalDate::parse),
        seriesId = seriesId,
        recurrenceDate = recurrenceDate?.let(LocalDate::parse),
        createdAt = Instant.parse(createdAt),
        updatedAt = Instant.parse(updatedAt),
        deletedAt = deletedAt?.let(Instant::parse),
    )
}
