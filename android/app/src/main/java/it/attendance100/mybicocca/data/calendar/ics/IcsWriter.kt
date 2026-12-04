package it.attendance100.mybicocca.data.calendar.ics

import it.attendance100.mybicocca.data.calendar.CalendarColors
import it.attendance100.mybicocca.data.calendar.CalendarFormats
import it.attendance100.mybicocca.data.calendar.RecurrenceRule
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.UserEventSeries
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneOffset
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter

/**
 * Writes calendars as iCalendar files for Google, Apple and Outlook.
 *
 * Timed events are written in Europe/Rome with its VTIMEZONE, so repeating events keep their wall
 * time across daylight saving changes. Lines end in CRLF and are folded at 75 octets.
 */
object IcsWriter {

    const val PRODUCT_ID = "-//MyBicocca//MyBicocca//IT"

    private val SNAPSHOT_EPOCH: Instant = Instant.parse("2025-01-01T00:00:00Z")
    private val UTC_STAMP: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'").withZone(ZoneOffset.UTC)
    private val LOCAL_STAMP: DateTimeFormatter = DateTimeFormatter.ofPattern("HHmm'00'")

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

    /** The UID of a university event, so a later export or live feed replaces it instead of adding a copy. */
    fun systemUid(id: CalendarEventId) = "${id.value}@mybicocca"

    /**
     * The SEQUENCE of a university event exported at [now]: minutes since 2025, so every export
     * supersedes the earlier ones.
     */
    fun snapshotSequence(now: Instant): Int = Duration.between(SNAPSHOT_EPOCH, now).toMinutes().toInt()

    /**
     * One calendar holding [events] in the given order; deleted ones are left out. A changed
     * occurrence is written with its series' start time as RECURRENCE-ID, and the series does not
     * list the day it replaces among its EXDATEs.
     *
     * @param dtstamp When the file is made.
     */
    fun write(name: String, colorKey: CalendarColorKey?, events: List<UserEventSeries>, dtstamp: Instant): String {
        val live = events.filter { it.deletedAt == null }
        val byId = live.associateBy { it.id }
        val replaced = live
            .filter { it.seriesId != null && it.recurrenceDate != null }
            .groupBy({ it.seriesId!! }, { it.recurrenceDate!! })
        val lines = mutableListOf(
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "PRODID:$PRODUCT_ID",
            "CALSCALE:GREGORIAN",
            "METHOD:PUBLISH",
            "X-WR-CALNAME:${IcsText.escape(name)}",
            "X-WR-TIMEZONE:${UserEventSeries.DEFAULT_TIME_ZONE}",
        )
        if (colorKey != null) {
            lines += "COLOR:${CalendarColors.cssName(colorKey)}"
            lines += "X-APPLE-CALENDAR-COLOR:${CalendarColors.hex(colorKey)}"
        }
        if (live.any { !it.allDay }) lines += ROME_VTIMEZONE
        for (event in live) {
            lines += vevent(event, byId[event.seriesId], replaced[event.id].orEmpty(), dtstamp)
        }
        lines += "END:VCALENDAR"
        return lines.joinToString("") { IcsText.fold(it) + "\r\n" }
    }

    private fun vevent(event: UserEventSeries, master: UserEventSeries?, replaced: List<LocalDate>, dtstamp: Instant): List<String> =
        buildList {
            add("BEGIN:VEVENT")
            add("UID:${event.uid}")
            add("DTSTAMP:${UTC_STAMP.format(dtstamp)}")
            event.recurrenceDate?.let { day ->
                val anchor = master ?: event
                add("RECURRENCE-ID" + moment(day, anchor.startTime.takeUnless { anchor.allDay }))
            }
            val startTime = event.startTime.takeUnless { event.allDay }
            val endTime = event.endTime.takeUnless { event.allDay }
            if (startTime == null) {
                add("DTSTART" + moment(event.startDate, null))
                add("DTEND" + moment(event.endDate.plusDays(1), null))
            } else {
                add("DTSTART" + moment(event.startDate, startTime))
                val pointInTime = endTime == null || (event.endDate == event.startDate && endTime == startTime)
                if (!pointInTime) add("DTEND" + moment(event.endDate, endTime))
            }
            // A changed occurrence never repeats on its own.
            val rrule = event.rrule.takeIf { event.recurrenceDate == null }
            rrule?.let { add("RRULE:" + rule(it, startTime)) }
            val exDates = (event.exDates - replaced.toSet()).distinct().sorted()
            if (rrule != null && exDates.isNotEmpty()) {
                val values = exDates.joinToString(",") { day -> moment(day, startTime).substringAfter(':') }
                add("EXDATE" + moment(exDates.first(), startTime).substringBefore(':') + ":" + values)
            }
            add("SUMMARY:${IcsText.escape(event.title)}")
            event.location?.takeIf { it.isNotBlank() }?.let { add("LOCATION:${IcsText.escape(it)}") }
            description(event)?.let { add("DESCRIPTION:${IcsText.escape(it)}") }
            event.url?.takeIf { it.isNotBlank() }?.let { add("URL:$it") }
            add("STATUS:${event.status.value}")
            add("SEQUENCE:${event.sequence}")
            add("LAST-MODIFIED:${UTC_STAMP.format(event.updatedAt)}")
            add("END:VEVENT")
        }

    /** Parameters and value of a date property: `;VALUE=DATE:yyyyMMdd` or `;TZID=Europe/Rome:yyyyMMddTHHmm00`. */
    private fun moment(day: LocalDate, time: LocalTime?): String =
        if (time == null) {
            ";VALUE=DATE:${CalendarFormats.basicDate(day)}"
        } else {
            ";TZID=${UserEventSeries.DEFAULT_TIME_ZONE}:${CalendarFormats.basicDate(day)}T${LOCAL_STAMP.format(time)}"
        }

    /** A timed series' UNTIL becomes the UTC instant of its last start, as RFC 5545 requires with TZID. */
    private fun rule(rrule: String, startTime: LocalTime?): String {
        val rule = RecurrenceRule.parse(rrule) ?: return rrule
        val until = rule.until ?: return rule.format()
        if (startTime == null) return rule.format()
        val instant = ZonedDateTime.of(until, startTime, CalendarFormats.ROME).toInstant()
        return rule.format(untilText = UTC_STAMP.format(instant))
    }

    /** The notes, then the linked course's name. */
    private fun description(event: UserEventSeries): String? {
        val parts = listOfNotNull(event.notes, event.course?.name).filter { it.isNotBlank() }
        return parts.takeIf { it.isNotEmpty() }?.joinToString("\n\n")
    }
}
