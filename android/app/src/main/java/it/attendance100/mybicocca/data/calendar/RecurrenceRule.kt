package it.attendance100.mybicocca.data.calendar

import java.time.DayOfWeek
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException

enum class RecurrenceFrequency { DAILY, WEEKLY, MONTHLY, YEARLY }

/**
 * The repeat rules a personal event can keep: every [interval] days, weeks, months or years, on
 * some weekdays (weekly only) or on one day of the month (monthly only), for [count] occurrences or
 * until [until]. Richer imported rules are turned into single events instead.
 *
 * A month that lacks the day, such as the 31st, is skipped, and so is February 29 outside leap
 * years, as RFC 5545 has it.
 *
 * Stored and exchanged as a canonical RRULE string, see [format].
 *
 * @property until The last day an occurrence may start on.
 */
data class RecurrenceRule(
    val frequency: RecurrenceFrequency,
    val interval: Int = 1,
    val byDay: Set<DayOfWeek> = emptySet(),
    val byMonthDay: Int? = null,
    val count: Int? = null,
    val until: LocalDate? = null,
) {
    init {
        require(interval >= 1) { "interval must be positive" }
        require(byDay.isEmpty() || frequency == RecurrenceFrequency.WEEKLY) { "BYDAY needs a weekly rule" }
        require(byMonthDay == null || frequency == RecurrenceFrequency.MONTHLY) { "BYMONTHDAY needs a monthly rule" }
        require(byMonthDay == null || byMonthDay in 1..31) { "BYMONTHDAY must be a day of the month" }
        require(count == null || count >= 1) { "COUNT must be positive" }
    }

    /** Parts in a fixed order, FREQ;INTERVAL;BYDAY;BYMONTHDAY;COUNT;UNTIL, with UNTIL as a date. */
    fun format(): String = format(until?.let(CalendarFormats::basicDate))

    /** [format] with UNTIL written as [untilText], for files that need it as an instant. */
    internal fun format(untilText: String?): String = buildList {
        add("FREQ=${frequency.name}")
        if (interval > 1) add("INTERVAL=$interval")
        if (byDay.isNotEmpty()) add("BYDAY=" + byDay.sorted().joinToString(",") { DAY_CODES.getValue(it) })
        byMonthDay?.let { add("BYMONTHDAY=$it") }
        count?.let { add("COUNT=$it") }
        untilText?.let { add("UNTIL=$it") }
    }.joinToString(";")

    internal fun toSpec() = RuleSpec(
        frequency = frequency,
        interval = interval,
        count = count,
        until = until,
        byDay = byDay.map { WeekdayNum(0, it) },
        byMonthDay = listOfNotNull(byMonthDay),
    )

    companion object {
        internal val DAY_CODES: Map<DayOfWeek, String> = mapOf(
            DayOfWeek.MONDAY to "MO",
            DayOfWeek.TUESDAY to "TU",
            DayOfWeek.WEDNESDAY to "WE",
            DayOfWeek.THURSDAY to "TH",
            DayOfWeek.FRIDAY to "FR",
            DayOfWeek.SATURDAY to "SA",
            DayOfWeek.SUNDAY to "SU",
        )

        internal fun dayOf(code: String): DayOfWeek? =
            DAY_CODES.entries.firstOrNull { it.value.equals(code, ignoreCase = true) }?.key

        /**
         * Reads a stored rule; null when it is not in the supported subset. Part names and values are
         * case-insensitive and may come in any order; WKST=MO is accepted and dropped.
         */
        fun parse(value: String): RecurrenceRule? {
            val parts = value.split(';').filter { it.isNotBlank() }.map { part ->
                val name = part.substringBefore('=', "").trim().uppercase()
                if (name.isEmpty()) return null
                name to part.substringAfter('=').trim()
            }
            if (parts.map { it.first }.toSet().size != parts.size) return null
            val map = parts.toMap()
            if (map.keys.any { it !in KNOWN_PARTS }) return null
            map["WKST"]?.let { if (dayOf(it) != DayOfWeek.MONDAY) return null }
            val frequency = map["FREQ"]?.let { name ->
                RecurrenceFrequency.entries.firstOrNull { it.name.equals(name, ignoreCase = true) }
            } ?: return null
            val interval = map["INTERVAL"]?.let { it.toIntOrNull() ?: return null } ?: 1
            val byDay = map["BYDAY"]?.split(',')?.map { dayOf(it.trim()) ?: return null }?.toSet().orEmpty()
            val byMonthDay = map["BYMONTHDAY"]?.let { it.toIntOrNull() ?: return null }
            val count = map["COUNT"]?.let { it.toIntOrNull() ?: return null }
            val until = map["UNTIL"]?.let { text ->
                try {
                    LocalDate.parse(text, DateTimeFormatter.BASIC_ISO_DATE)
                } catch (_: DateTimeParseException) {
                    return null
                }
            }
            return runCatching { RecurrenceRule(frequency, interval, byDay, byMonthDay, count, until) }.getOrNull()
        }

        private val KNOWN_PARTS = setOf("FREQ", "INTERVAL", "BYDAY", "BYMONTHDAY", "COUNT", "UNTIL", "WKST")
    }
}
