package it.attendance100.mybicocca.data.calendar.ics

import it.attendance100.mybicocca.core.text.SnapshotText
import it.attendance100.mybicocca.data.calendar.CalendarColors
import it.attendance100.mybicocca.data.calendar.CalendarFormats
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

/**
 * One event as an iCalendar file writes it. Times are Europe/Rome wall-clock times.
 *
 * @property startTime Null for an event that fills its day.
 * @property endTime Null for an all-day event; equal to [startTime] for a point in time.
 */
data class IcsEvent(
    val uid: String,
    val title: String,
    val notes: String?,
    val location: String?,
    val date: LocalDate,
    val startTime: LocalTime?,
    val endTime: LocalTime?,
    val cancelled: Boolean,
    val sequence: Int,
    val updatedAt: Instant,
)

/**
 * Writes the calendar's lessons and exams as iCalendar files for Google, Apple and Outlook, the
 * way the web app writes them, byte for byte.
 *
 * Timed events are written in Europe/Rome with its VTIMEZONE. Lines end in CRLF and are folded at
 * 75 octets.
 */
object IcsWriter {

    const val PRODUCT_ID = "-//MyBicocca//MyBicocca//IT"
    private const val TIME_ZONE = "Europe/Rome"

    private val SNAPSHOT_EPOCH: Instant = Instant.parse("2025-01-01T00:00:00Z")
    private val UTC_STAMP: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'").withZone(ZoneOffset.UTC)
    private val LOCAL_STAMP: DateTimeFormatter = DateTimeFormatter.ofPattern("HHmm'00'")
    private val SNAPSHOT_TIME: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")

    /** The Europe/Rome definition files carry; calendar apps that do not know the zone read it from here. */
    internal val ROME_VTIMEZONE = listOf(
        "BEGIN:VTIMEZONE",
        "TZID:Europe/Rome",
        "X-LIC-LOCATION:Europe/Rome",
        "BEGIN:DAYLIGHT",
        "TZOFFSETFROM:+0100",
        "TZOFFSETTO:+0200",
        "TZNAME:CEST",
        "DTSTART:19700329T020000",
        "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU",
        "END:DAYLIGHT",
        "BEGIN:STANDARD",
        "TZOFFSETFROM:+0200",
        "TZOFFSETTO:+0100",
        "TZNAME:CET",
        "DTSTART:19701025T030000",
        "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU",
        "END:STANDARD",
        "END:VTIMEZONE",
    )

    /** The UID of a university event, so a later export replaces it instead of adding a copy. */
    fun systemUid(id: CalendarEventId) = "${id.value}@mybicocca"

    /**
     * The SEQUENCE of a university event exported at [now]: minutes since 2025, so every export
     * supersedes the earlier ones.
     */
    fun snapshotSequence(now: Instant): Int = Duration.between(SNAPSHOT_EPOCH, now).toMinutes().toInt()

    /**
     * A snapshot of [events] as a calendar named [name], as the web app writes one: events keep
     * their ids as UIDs and a sequence that grows with time, names in capitals are title-cased, a
     * lesson's notes name its teachers, and an exam takes its whole day, since Esse3 gives no
     * duration, with its start time in the notes as [examStart] words it (`{time}` stands for the
     * time).
     */
    fun snapshot(name: String, colorKey: CalendarColorKey?, events: List<CalendarEvent>, examStart: String, now: Instant): String {
        val sequence = snapshotSequence(now)
        val rows = events.sortedWith(compareBy({ it.date }, { it.start }, { it.id.value })).map { event ->
            val exam = event is CalendarEvent.Exam || event is CalendarEvent.PublicExam
            IcsEvent(
                uid = systemUid(event.id),
                title = SnapshotText.name(event.title),
                notes = when (event) {
                    is CalendarEvent.Lesson -> event.teachers.joinToString(", ", transform = SnapshotText::name)
                    is CalendarEvent.Exam -> listOf(event.examTypeLabel.orEmpty(), examStart.replace("{time}", event.start.format(SNAPSHOT_TIME)))
                        .filter { it.isNotEmpty() }
                        .joinToString("\n")
                    is CalendarEvent.PublicExam -> listOfNotNull(event.examType, event.time?.let { examStart.replace("{time}", it.format(SNAPSHOT_TIME)) })
                        .filter { it.isNotEmpty() }
                        .joinToString("\n")
                    else -> event.notes.orEmpty()
                }.ifEmpty { null },
                location = event.location
                    ?.let { listOf(it.building, it.room).filter { part -> !part.isNullOrBlank() }.joinToString(" · ") }
                    ?.ifEmpty { null },
                date = event.date,
                startTime = event.start.takeUnless { exam },
                endTime = event.end.takeUnless { exam },
                cancelled = event.status == EventStatus.CANCELLED,
                sequence = sequence,
                updatedAt = now,
            )
        }
        return write(name, colorKey, rows, now)
    }

    /** One calendar holding [events] in the given order. [dtstamp] is when the file is made. */
    fun write(name: String, colorKey: CalendarColorKey?, events: List<IcsEvent>, dtstamp: Instant): String {
        val lines = mutableListOf(
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "PRODID:$PRODUCT_ID",
            "CALSCALE:GREGORIAN",
            "METHOD:PUBLISH",
            "X-WR-CALNAME:${IcsText.escape(name)}",
            "X-WR-TIMEZONE:$TIME_ZONE",
        )
        if (colorKey != null) {
            lines += "COLOR:${CalendarColors.cssName(colorKey)}"
            lines += "X-APPLE-CALENDAR-COLOR:${CalendarColors.hex(colorKey)}"
        }
        if (events.any { it.startTime != null }) lines += ROME_VTIMEZONE
        events.forEach { lines += vevent(it, dtstamp) }
        lines += "END:VCALENDAR"
        return lines.joinToString("") { IcsText.fold(it) + "\r\n" }
    }

    private fun vevent(event: IcsEvent, dtstamp: Instant): List<String> = buildList {
        add("BEGIN:VEVENT")
        add("UID:${event.uid}")
        add("DTSTAMP:${UTC_STAMP.format(dtstamp)}")
        val startTime = event.startTime
        if (startTime == null) {
            add("DTSTART" + moment(event.date, null))
            add("DTEND" + moment(event.date.plusDays(1), null))
        } else {
            add("DTSTART" + moment(event.date, startTime))
            val endTime = event.endTime
            if (endTime != null && endTime != startTime) add("DTEND" + moment(event.date, endTime))
        }
        add("SUMMARY:${IcsText.escape(event.title)}")
        event.location?.takeIf { it.isNotBlank() }?.let { add("LOCATION:${IcsText.escape(it)}") }
        event.notes?.takeIf { it.isNotBlank() }?.let { add("DESCRIPTION:${IcsText.escape(it)}") }
        add("STATUS:${if (event.cancelled) "CANCELLED" else "CONFIRMED"}")
        add("SEQUENCE:${event.sequence}")
        add("LAST-MODIFIED:${UTC_STAMP.format(event.updatedAt)}")
        add("END:VEVENT")
    }

    /** Parameters and value of a date property: `;VALUE=DATE:yyyyMMdd` or `;TZID=Europe/Rome:yyyyMMddTHHmm00`. */
    private fun moment(day: LocalDate, time: LocalTime?): String =
        if (time == null) {
            ";VALUE=DATE:${CalendarFormats.basicDate(day)}"
        } else {
            ";TZID=$TIME_ZONE:${CalendarFormats.basicDate(day)}T${LOCAL_STAMP.format(time)}"
        }
}
