package it.attendance100.mybicocca.data.calendar

import java.time.LocalDate
import java.time.temporal.ChronoUnit

/** Turns a series into the days its occurrences start on, for a range of days. */
object RecurrenceExpander {

    /** Most occurrences one series yields per query, so a daily rule cannot flood a long range. */
    const val QUERY_CAP = 1000

    /**
     * The start days of the occurrences whose span, from start day to end day, overlaps
     * [rangeStart]..[rangeEnd], in order, at most [cap] of them. COUNT counts occurrences before
     * [exDates] are removed; occurrences before the range do not count toward [cap].
     *
     * @param startDate The series' first day.
     * @param endDate The end day of the first occurrence; later occurrences span as many days.
     */
    fun starts(
        startDate: LocalDate,
        endDate: LocalDate,
        rule: RecurrenceRule?,
        exDates: Collection<LocalDate>,
        rangeStart: LocalDate,
        rangeEnd: LocalDate,
        cap: Int = QUERY_CAP,
    ): List<LocalDate> {
        val span = ChronoUnit.DAYS.between(startDate, endDate).coerceAtLeast(0)
        if (rule == null) {
            return if (startDate <= rangeEnd && endDate >= rangeStart) listOf(startDate) else emptyList()
        }
        val skip = exDates.toSet()
        return rule.toSpec()
            .dates(startDate, from = rangeStart.minusDays(span))
            .takeWhile { it <= rangeEnd }
            .filter { it.plusDays(span) >= rangeStart && it !in skip }
            .take(cap)
            .toList()
    }

    /**
     * The end day of the series' last occurrence, counting the days it skips; null when the
     * rule never ends or there is no rule.
     */
    fun lastDate(startDate: LocalDate, endDate: LocalDate, rule: RecurrenceRule?): LocalDate? {
        if (rule == null || (rule.count == null && rule.until == null)) return null
        val span = ChronoUnit.DAYS.between(startDate, endDate).coerceAtLeast(0)
        val last = rule.toSpec().dates(startDate).lastOrNull() ?: startDate
        return last.plusDays(span)
    }

    /** [lastDate] for a stored rule string; null as well when the rule cannot be read. */
    fun lastDate(startDate: LocalDate, endDate: LocalDate, rrule: String?): LocalDate? =
        lastDate(startDate, endDate, rrule?.let(RecurrenceRule::parse))
}
