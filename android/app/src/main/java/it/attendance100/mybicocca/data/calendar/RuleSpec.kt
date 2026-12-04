package it.attendance100.mybicocca.data.calendar

import java.time.DayOfWeek
import java.time.LocalDate
import java.time.YearMonth
import java.time.temporal.ChronoUnit
import java.time.temporal.TemporalAdjusters

/** A weekday in a BYDAY list; [ordinal] 0 means every such day, 2 the second, -1 the last. */
internal data class WeekdayNum(val ordinal: Int, val day: DayOfWeek)

/**
 * An RFC 5545 repeat rule at day granularity, the engine behind both the supported subset and the
 * one-off expansion of richer imported rules. Times are not involved: every occurrence starts at
 * the series' start time.
 *
 * @property until The last day an occurrence may start on, already resolved to a date.
 */
internal data class RuleSpec(
    val frequency: RecurrenceFrequency,
    val interval: Int = 1,
    val count: Int? = null,
    val until: LocalDate? = null,
    val byDay: List<WeekdayNum> = emptyList(),
    val byMonthDay: List<Int> = emptyList(),
    val byMonth: List<Int> = emptyList(),
    val byYearDay: List<Int> = emptyList(),
    val byWeekNo: List<Int> = emptyList(),
    val bySetPos: List<Int> = emptyList(),
    val weekStart: DayOfWeek = DayOfWeek.MONDAY,
) {

    /**
     * The days the rule generates from [start] on, in order, ending at COUNT or UNTIL. [start] is
     * always the first and counts toward COUNT, even when the rule does not match it, as RFC 5545
     * has it. With no COUNT, [from] lets the walk skip whole periods that end before it.
     */
    fun dates(start: LocalDate, from: LocalDate? = null): Sequence<LocalDate> = sequence {
        if (until != null && start > until) return@sequence
        yield(start)
        var emitted = 1
        if (count != null && emitted >= count) return@sequence
        var period = if (count == null && from != null && from > start) firstPeriodNear(start, from) else 0L
        // A rule that can never match, such as February 30, must still end.
        val horizon = start.plusYears(HORIZON_YEARS)
        while (true) {
            val periodStart = periodStart(start, period)
            if (periodStart > horizon) return@sequence
            if (until != null && periodStart > until) return@sequence
            for (date in candidates(start, periodStart)) {
                if (date <= start) continue
                if (until != null && date > until) return@sequence
                yield(date)
                emitted++
                if (count != null && emitted >= count) return@sequence
            }
            period++
        }
    }

    private fun periodStart(start: LocalDate, period: Long): LocalDate {
        val step = period * interval
        return when (frequency) {
            RecurrenceFrequency.DAILY -> start.plusDays(step)
            RecurrenceFrequency.WEEKLY -> weekOf(start).plusWeeks(step)
            RecurrenceFrequency.MONTHLY -> start.withDayOfMonth(1).plusMonths(step)
            RecurrenceFrequency.YEARLY -> start.withDayOfYear(1).plusYears(step)
        }
    }

    private fun firstPeriodNear(start: LocalDate, from: LocalDate): Long {
        val units = when (frequency) {
            RecurrenceFrequency.DAILY -> ChronoUnit.DAYS.between(start, from)
            RecurrenceFrequency.WEEKLY -> ChronoUnit.WEEKS.between(weekOf(start), weekOf(from))
            RecurrenceFrequency.MONTHLY -> ChronoUnit.MONTHS.between(YearMonth.from(start), YearMonth.from(from))
            RecurrenceFrequency.YEARLY -> (from.year - start.year).toLong()
        }
        return (units / interval - 1).coerceAtLeast(0)
    }

    private fun weekOf(date: LocalDate): LocalDate = date.with(TemporalAdjusters.previousOrSame(weekStart))

    private fun candidates(start: LocalDate, periodStart: LocalDate): List<LocalDate> {
        val raw = when (frequency) {
            RecurrenceFrequency.DAILY -> listOf(periodStart).filter {
                inMonths(it) && onMonthDays(it) && onYearDays(it) && onWeekdays(it)
            }
            RecurrenceFrequency.WEEKLY -> (0L..6L).map(periodStart::plusDays).filter {
                (if (byDay.isEmpty()) it.dayOfWeek == start.dayOfWeek else onWeekdays(it)) && inMonths(it)
            }
            RecurrenceFrequency.MONTHLY ->
                if (inMonths(periodStart)) monthDays(YearMonth.from(periodStart), start) else emptyList()
            RecurrenceFrequency.YEARLY -> yearDays(periodStart.year, start)
        }
        val sorted = raw.distinct().sorted()
        if (bySetPos.isEmpty()) return sorted
        return bySetPos
            .mapNotNull { if (it > 0) sorted.getOrNull(it - 1) else sorted.getOrNull(sorted.size + it) }
            .distinct()
            .sorted()
    }

    private fun monthDays(month: YearMonth, start: LocalDate): List<LocalDate> = when {
        byMonthDay.isNotEmpty() -> byMonthDay.mapNotNull { dayOfMonth(month, it) }.filter(::onWeekdays)
        byDay.isNotEmpty() -> byDay.flatMap { weekdaysIn(month.atDay(1), month.atEndOfMonth(), it) }
        else -> listOfNotNull(dayOfMonth(month, start.dayOfMonth))
    }

    private fun yearDays(year: Int, start: LocalDate): List<LocalDate> = when {
        byWeekNo.isNotEmpty() -> byWeekNo.flatMap { weekNumber(year, it) }.filter {
            (if (byDay.isEmpty()) it.dayOfWeek == start.dayOfWeek else onWeekdays(it)) &&
                inMonths(it) && onMonthDays(it) && onYearDays(it)
        }
        byMonth.isNotEmpty() -> byMonth.flatMap { monthDays(YearMonth.of(year, it), start) }
        byYearDay.isNotEmpty() -> byYearDay.mapNotNull { dayOfYear(year, it) }.filter(::onWeekdays)
        byMonthDay.isNotEmpty() -> (1..12).flatMap { month ->
            byMonthDay.mapNotNull { dayOfMonth(YearMonth.of(year, month), it) }
        }.filter(::onWeekdays)
        byDay.isNotEmpty() -> byDay.flatMap { weekdaysIn(LocalDate.of(year, 1, 1), LocalDate.of(year, 12, 31), it) }
        else -> listOfNotNull(dayOfMonth(YearMonth.of(year, start.monthValue), start.dayOfMonth))
    }

    private fun inMonths(date: LocalDate) = byMonth.isEmpty() || date.monthValue in byMonth

    private fun onMonthDays(date: LocalDate) =
        byMonthDay.isEmpty() || byMonthDay.any { dayOfMonth(YearMonth.from(date), it) == date }

    private fun onYearDays(date: LocalDate) = byYearDay.isEmpty() || byYearDay.any { dayOfYear(date.year, it) == date }

    /** BYDAY as a filter, where ordinals do not apply. */
    private fun onWeekdays(date: LocalDate) = byDay.isEmpty() || byDay.any { it.day == date.dayOfWeek }

    private fun weekdaysIn(first: LocalDate, last: LocalDate, weekday: WeekdayNum): List<LocalDate> {
        val all = generateSequence(first.with(TemporalAdjusters.nextOrSame(weekday.day))) { it.plusWeeks(1) }
            .takeWhile { it <= last }
            .toList()
        return when {
            weekday.ordinal == 0 -> all
            weekday.ordinal > 0 -> listOfNotNull(all.getOrNull(weekday.ordinal - 1))
            else -> listOfNotNull(all.getOrNull(all.size + weekday.ordinal))
        }
    }

    private fun dayOfMonth(month: YearMonth, day: Int): LocalDate? {
        val resolved = if (day > 0) day else month.lengthOfMonth() + day + 1
        return if (resolved in 1..month.lengthOfMonth()) month.atDay(resolved) else null
    }

    private fun dayOfYear(year: Int, day: Int): LocalDate? {
        val length = LocalDate.of(year, 1, 1).lengthOfYear()
        val resolved = if (day > 0) day else length + day + 1
        return if (resolved in 1..length) LocalDate.ofYearDay(year, resolved) else null
    }

    /** The days of week [number] of [year]; week 1 is the first with at least four days in the year. */
    private fun weekNumber(year: Int, number: Int): List<LocalDate> {
        val first = firstWeek(year)
        val weeks = ChronoUnit.WEEKS.between(first, firstWeek(year + 1)).toInt()
        val index = if (number > 0) number - 1 else weeks + number
        if (index !in 0 until weeks) return emptyList()
        val weekStart = first.plusWeeks(index.toLong())
        return (0L..6L).map(weekStart::plusDays)
    }

    private fun firstWeek(year: Int): LocalDate {
        val janFirst = LocalDate.of(year, 1, 1)
        val start = janFirst.with(TemporalAdjusters.previousOrSame(weekStart))
        return if (ChronoUnit.DAYS.between(start, janFirst) <= 3) start else start.plusWeeks(1)
    }

    private companion object {
        const val HORIZON_YEARS = 200L
    }
}
