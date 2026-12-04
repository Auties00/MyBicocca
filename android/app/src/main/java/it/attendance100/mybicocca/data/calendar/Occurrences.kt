package it.attendance100.mybicocca.data.calendar

import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.UserEventSeries
import java.time.LocalDate
import java.time.LocalTime
import java.time.temporal.ChronoUnit

/**
 * One occurrence of a personal event.
 *
 * @property eventId `user_<series id>_<yyyymmdd>`, from the day the occurrence belongs to in its
 *   series: its start day, or for a changed occurrence the day it replaces. It stays the same when a
 *   one-off starts repeating, gains a day, or is moved on its own.
 * @property series The row it comes from: the series, or the changed occurrence's own row.
 * @property recurring Whether it belongs to a repeating series.
 */
data class UserOccurrence(
    val eventId: CalendarEventId,
    val series: UserEventSeries,
    val startDate: LocalDate,
    val endDate: LocalDate,
    val recurring: Boolean,
) {
    val allDay: Boolean get() = series.allDay

    /**
     * The occurrence cut into one piece per day. A timed occurrence over several days runs from its
     * start to the end of the first day, fills the days between, and runs from midnight on the last
     * day; one ending exactly at midnight has no piece on that day.
     */
    fun pieces(): List<OccurrencePiece> {
        val days = generateSequence(startDate) { it.plusDays(1) }.takeWhile { it <= endDate }.toList()
        val start = series.startTime
        val end = series.endTime
        val spans = if (allDay || start == null || end == null) {
            days.map { Triple(it, LocalTime.MIN, LocalTime.MAX) }
        } else if (days.size == 1) {
            listOf(Triple(startDate, start, end))
        } else {
            days.mapIndexedNotNull { index, day ->
                when (index) {
                    0 -> Triple(day, start, LocalTime.MAX)
                    days.lastIndex -> if (end == LocalTime.MIDNIGHT) null else Triple(day, LocalTime.MIN, end)
                    else -> Triple(day, LocalTime.MIN, LocalTime.MAX)
                }
            }
        }
        return spans.mapIndexed { index, (day, from, to) ->
            OccurrencePiece(
                occurrence = this,
                date = day,
                start = from,
                end = to,
                allDay = allDay || (index > 0 && index < days.lastIndex),
                continuesBefore = index > 0,
                continuesAfter = index < spans.lastIndex,
            )
        }
    }
}

/**
 * The part of a [UserOccurrence] on one day, as the calendar draws it.
 *
 * @property allDay Whether it fills the day: all-day events, and the middle days of a long timed one.
 * @property end [LocalTime.MAX] when it runs to the end of the day.
 */
data class OccurrencePiece(
    val occurrence: UserOccurrence,
    val date: LocalDate,
    val start: LocalTime,
    val end: LocalTime,
    val allDay: Boolean,
    val continuesBefore: Boolean,
    val continuesAfter: Boolean,
) {
    /**
     * Unique per day, as lists keyed by event id need: the occurrence's [UserOccurrence.eventId] on
     * its first day, with `_<yyyymmdd>` of the day added on the days after.
     */
    val id: CalendarEventId
        get() = if (date == occurrence.startDate) {
            occurrence.eventId
        } else {
            CalendarEventId("${occurrence.eventId.value}_${CalendarFormats.basicDate(date)}")
        }
}

/** Expands stored personal events into the occurrences a range of days shows. */
object Occurrences {

    private const val ID_PREFIX = "user_"

    fun eventId(seriesId: String, day: LocalDate) = CalendarEventId("$ID_PREFIX${seriesId}_${CalendarFormats.basicDate(day)}")

    /**
     * The occurrences of [rows], series and changed occurrences alike, that overlap
     * [rangeStart]..[rangeEnd], ordered by start. Deleted rows are left out, and so is a series day
     * that a changed occurrence replaces, even if the series does not list it among its exDates.
     */
    fun of(
        rows: List<UserEventSeries>,
        rangeStart: LocalDate,
        rangeEnd: LocalDate,
        cap: Int = RecurrenceExpander.QUERY_CAP,
    ): List<UserOccurrence> {
        val live = rows.filter { it.deletedAt == null }
        val replaced = live
            .filter { it.seriesId != null && it.recurrenceDate != null }
            .groupBy({ it.seriesId!! }, { it.recurrenceDate!! })
        return live.flatMap { row ->
            val span = ChronoUnit.DAYS.between(row.startDate, row.endDate).coerceAtLeast(0)
            // A changed occurrence needs both; a row with only one of them is read as a series.
            val override = row.seriesId != null && row.recurrenceDate != null
            val masterId = if (override) row.seriesId!! else row.id
            val rule = if (override) null else row.rrule?.let(RecurrenceRule::parse)
            val skip = if (override) emptyList() else row.exDates + replaced[row.id].orEmpty()
            RecurrenceExpander.starts(row.startDate, row.endDate, rule, skip, rangeStart, rangeEnd, cap).map { start ->
                UserOccurrence(
                    eventId = eventId(masterId, if (override) row.recurrenceDate!! else start),
                    series = row,
                    startDate = start,
                    endDate = start.plusDays(span),
                    recurring = override || rule != null,
                )
            }
        }.sortedWith(compareBy({ it.startDate }, { it.series.startTime ?: LocalTime.MIN }))
    }

    /** The per-day pieces of [of] on the days of the range, ordered by day, start, end and id. */
    fun pieces(rows: List<UserEventSeries>, rangeStart: LocalDate, rangeEnd: LocalDate): List<OccurrencePiece> =
        of(rows, rangeStart, rangeEnd)
            .flatMap { it.pieces() }
            .filter { it.date in rangeStart..rangeEnd }
            .sortedWith(compareBy({ it.date }, { it.start }, { it.end }, { it.id.value }))
}
