package it.attendance100.mybicocca.data.calendar.ics

import it.attendance100.mybicocca.data.calendar.CalendarFormats
import it.attendance100.mybicocca.data.calendar.RecurrenceFrequency
import it.attendance100.mybicocca.data.calendar.RecurrenceRule
import it.attendance100.mybicocca.data.calendar.RuleSpec
import it.attendance100.mybicocca.data.calendar.WeekdayNum
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneOffset
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException

/** How the reader keeps an imported RRULE. */
internal sealed interface IcsRule {
    /** In the supported subset: stored as a live rule. */
    data class Kept(val rule: RecurrenceRule) : IcsRule

    /** Richer than the subset: turned into single events. */
    data class Expanded(val spec: RuleSpec) : IcsRule

    /** Unreadable, or repeating within a day: only the first occurrence is kept. */
    data object Invalid : IcsRule
}

internal object IcsRecurrence {

    private val WEEKDAY = Regex("""([+-]?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)""", RegexOption.IGNORE_CASE)
    private val DATE_TIME = Regex("""(\d{8})T(\d{2})(\d{2})(\d{2})Z?""")

    /**
     * Reads [value] for a series starting at [startTime] Italian time, or at midnight when all-day.
     * UNTIL becomes the last day whose occurrence starts no later than it.
     */
    fun read(value: String, startTime: LocalTime?, hasRdates: Boolean): IcsRule {
        val parts = value.split(';').filter { it.isNotBlank() }.map { part ->
            if ('=' !in part) return IcsRule.Invalid
            part.substringBefore('=').trim().uppercase() to part.substringAfter('=').trim()
        }.toMap()
        val frequency = when (parts["FREQ"]?.uppercase()) {
            "DAILY" -> RecurrenceFrequency.DAILY
            "WEEKLY" -> RecurrenceFrequency.WEEKLY
            "MONTHLY" -> RecurrenceFrequency.MONTHLY
            "YEARLY" -> RecurrenceFrequency.YEARLY
            else -> return IcsRule.Invalid
        }
        if (parts.keys.any { it == "BYHOUR" || it == "BYMINUTE" || it == "BYSECOND" }) return IcsRule.Invalid
        val interval = parts["INTERVAL"]?.let { it.toIntOrNull()?.takeIf { n -> n >= 1 } ?: return IcsRule.Invalid } ?: 1
        val count = parts["COUNT"]?.let { it.toIntOrNull()?.takeIf { n -> n >= 1 } ?: return IcsRule.Invalid }
        val until = parts["UNTIL"]?.let { untilDate(it, startTime ?: LocalTime.MIDNIGHT) ?: return IcsRule.Invalid }
        val byDay = parts["BYDAY"]?.split(',')?.map { token ->
            val match = WEEKDAY.matchEntire(token.trim()) ?: return IcsRule.Invalid
            val written = match.groupValues[1].takeIf { it.isNotEmpty() }
            val ordinal = written?.toInt() ?: 0
            // "0MO" is no weekday, and no period has more than 53 of one.
            if (written != null && (ordinal == 0 || kotlin.math.abs(ordinal) > 53)) return IcsRule.Invalid
            WeekdayNum(ordinal, RecurrenceRule.dayOf(match.groupValues[2]) ?: return IcsRule.Invalid)
        }.orEmpty()
        val byMonthDay = numbers(parts["BYMONTHDAY"], 31) ?: return IcsRule.Invalid
        val byMonth = numbers(parts["BYMONTH"], 12, signed = false) ?: return IcsRule.Invalid
        val byYearDay = numbers(parts["BYYEARDAY"], 366) ?: return IcsRule.Invalid
        val byWeekNo = numbers(parts["BYWEEKNO"], 53) ?: return IcsRule.Invalid
        val bySetPos = numbers(parts["BYSETPOS"], 366) ?: return IcsRule.Invalid
        val weekStart = parts["WKST"]?.let { RecurrenceRule.dayOf(it) ?: return IcsRule.Invalid } ?: DayOfWeek.MONDAY
        // RFC 5545 allows week numbers in yearly rules only.
        if (byWeekNo.isNotEmpty() && frequency != RecurrenceFrequency.YEARLY) return IcsRule.Invalid

        val spec = RuleSpec(
            frequency = frequency,
            interval = interval,
            count = count,
            until = until,
            byDay = byDay,
            byMonthDay = byMonthDay,
            byMonth = byMonth,
            byYearDay = byYearDay,
            byWeekNo = byWeekNo,
            bySetPos = bySetPos,
            weekStart = weekStart,
        )
        val weekly = frequency == RecurrenceFrequency.WEEKLY
        val kept = !hasRdates &&
            byMonth.isEmpty() && byYearDay.isEmpty() && byWeekNo.isEmpty() && bySetPos.isEmpty() &&
            (byDay.isEmpty() || (weekly && byDay.all { it.ordinal == 0 })) &&
            (byMonthDay.isEmpty() || (frequency == RecurrenceFrequency.MONTHLY && byMonthDay.size == 1 && byMonthDay[0] > 0)) &&
            // The week start only changes which days pair up when weeks are skipped.
            !(weekly && interval > 1 && weekStart != DayOfWeek.MONDAY)
        if (!kept) return IcsRule.Expanded(spec)
        return IcsRule.Kept(
            RecurrenceRule(
                frequency = frequency,
                interval = interval,
                byDay = byDay.mapTo(mutableSetOf()) { it.day },
                byMonthDay = byMonthDay.firstOrNull(),
                count = count,
                until = until,
            ),
        )
    }

    private fun numbers(value: String?, max: Int, signed: Boolean = true): List<Int>? {
        if (value == null) return emptyList()
        return value.split(',').map { token ->
            val number = token.trim().removePrefix("+").toIntOrNull() ?: return null
            val magnitude = if (signed) kotlin.math.abs(number) else number
            if (magnitude !in 1..max) return null
            number
        }
    }

    private fun untilDate(value: String, startTime: LocalTime): LocalDate? {
        val text = value.trim().uppercase()
        if (text.length == 8) {
            return try {
                LocalDate.parse(text, DateTimeFormatter.BASIC_ISO_DATE)
            } catch (_: DateTimeParseException) {
                null
            }
        }
        val utc = text.endsWith("Z")
        val match = DATE_TIME.matchEntire(text) ?: return null
        val (digits, hour, minute, second) = match.destructured
        val date = try {
            LocalDate.parse(digits, DateTimeFormatter.BASIC_ISO_DATE)
        } catch (_: DateTimeParseException) {
            return null
        }
        if (hour.toInt() > 23 || minute.toInt() > 59 || second.toInt() > 60) return null
        val local = LocalDateTime.of(date, LocalTime.of(hour.toInt(), minute.toInt(), minOf(second.toInt(), 59)))
        val instant: Instant = if (utc) local.toInstant(ZoneOffset.UTC) else ZonedDateTime.of(local, CalendarFormats.ROME).toInstant()
        val day = instant.atZone(CalendarFormats.ROME).toLocalDate()
        return if (ZonedDateTime.of(day, startTime, CalendarFormats.ROME).toInstant() <= instant) day else day.minusDays(1)
    }
}
