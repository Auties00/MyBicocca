package it.attendance100.mybicocca.data.calendar

import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException

/** The text forms calendar records use in files and storage. */
object CalendarFormats {

    /** The zone every personal event's wall-clock times are in. */
    val ROME: ZoneId = ZoneId.of("Europe/Rome")

    private val TIME = Regex("""([01]\d|2[0-3]):([0-5]\d)""")
    private val INSTANT: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC)
    private val BASIC_DATE: DateTimeFormatter = DateTimeFormatter.BASIC_ISO_DATE

    /** "HH:mm", or null for anything else, such as "25:00". */
    fun parseTime(value: String?): LocalTime? =
        value?.let(TIME::matchEntire)?.let { LocalTime.of(it.groupValues[1].toInt(), it.groupValues[2].toInt()) }

    fun formatTime(time: LocalTime): String = "%02d:%02d".format(time.hour, time.minute)

    /** An ISO date, or null when it is malformed or impossible, such as February 30. */
    fun parseDate(value: String?): LocalDate? = value?.let {
        try {
            LocalDate.parse(it)
        } catch (_: DateTimeParseException) {
            null
        }
    }

    fun parseInstant(value: String?): Instant? = value?.let {
        try {
            Instant.parse(it)
        } catch (_: DateTimeParseException) {
            null
        }
    }

    /** Always with milliseconds, as both apps write it: "2026-12-04T10:00:00.000Z". */
    fun formatInstant(instant: Instant): String = INSTANT.format(instant)

    /** "yyyyMMdd", as in occurrence ids and iCalendar dates. */
    fun basicDate(date: LocalDate): String = BASIC_DATE.format(date)
}
