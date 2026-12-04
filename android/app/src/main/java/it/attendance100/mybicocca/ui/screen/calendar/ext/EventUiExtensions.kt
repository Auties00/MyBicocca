package it.attendance100.mybicocca.ui.screen.calendar.ext

import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.ui.res.stringResource
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.domain.model.calendar.CalendarCatalog
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.calendarId
import it.attendance100.mybicocca.domain.model.calendar.isAllDay
import it.attendance100.mybicocca.ui.screen.calendar.theme.EventColorVariant
import it.attendance100.mybicocca.ui.screen.calendar.theme.EventPalette
import it.attendance100.mybicocca.ui.screen.calendar.theme.LocalCalendarCatalog
import it.attendance100.mybicocca.ui.screen.calendar.theme.LocalEventPalette
import java.time.LocalDateTime
import java.time.LocalTime

/**
 * True when the event occupies a single instant, not an interval — deadlines are the case
 * in point. Cards and the detail sheet render one time for such events, never a
 * fabricated range.
 */
val CalendarEvent.isPointInTime: Boolean
    get() = start == end && !isAllDay

/** True while [now] falls within the event's span on the event's own date; never for all-day events. */
fun CalendarEvent.isInProgress(now: LocalDateTime): Boolean {
    if (isAllDay || now.toLocalDate() != date) return false
    val t = now.toLocalTime()
    return !t.isBefore(start) && t.isBefore(end)
}

/** Scheduled length in whole minutes, floored at zero; an all-day event takes none. */
fun CalendarEvent.durationMinutes(): Int {
    if (isAllDay) return 0
    return (end.minuteOfDay() - start.minuteOfDay()).coerceAtLeast(0)
}

/** Minutes since midnight; [LocalTime.MAX], which ends a day piece of a longer event, counts as 24:00. */
internal fun LocalTime.minuteOfDay(): Int = if (this == LocalTime.MAX) 24 * 60 else hour * 60 + minute

/**
 * Building and room joined as "U6 · U6-15", a single part when the other is missing, and
 * the empty string when the event carries no location.
 */
fun CalendarEvent.locationLine(): String {
    val loc = location ?: return ""
    return listOfNotNull(loc.building?.takeIf { it.isNotBlank() }, loc.room?.takeIf { it.isNotBlank() })
        .joinToString(" · ")
}

/** Comma-separated teacher names for lessons; empty for kinds that carry no people. */
fun CalendarEvent.peopleLine(): String = when (this) {
    is CalendarEvent.Lesson -> teachers.joinToString(", ")
    else -> ""
}

/** Dense-cell text: the precomputed short label when usable, the first four title characters uppercased as fallback. */
fun CalendarEvent.compactLabel(): String =
    shortLabel?.takeIf { it.isNotBlank() } ?: title.take(4).uppercase()

/**
 * Hash key into the lesson color pool: the normalized title, so recurring lessons of one course
 * share a swatch; the id when blank. A personal event hashes the course it is linked to, so a
 * study session wears its course's colour, and its own title otherwise, falling back to its series
 * so every day of it keeps one colour.
 */
private fun CalendarEvent.colorVariantKey(): String {
    if (this !is CalendarEvent.UserEvent) return title.trim().lowercase().ifBlank { id.value }
    val name = courseName?.takeIf { it.isNotEmpty() } ?: title
    return name.trim().lowercase().ifBlank { seriesId }
}

/** Deterministic pool pick: hashes [key] onto [EventPalette.variants], so equal keys always land on the same swatch. */
fun EventPalette.colorVariantFor(key: String): EventColorVariant {
    val idx = (key.hashCode() and 0x7FFFFFFF) % variants.size
    return variants[idx]
}

/**
 * The event's swatch at [now]. In-progress events take the dedicated in-progress variant; then
 * the colour the student picked for the event's calendar in [catalog]; otherwise lessons and
 * personal events rotate through the hash pool for variety while every other kind keeps its fixed
 * identity color, recognizable across the whole calendar.
 */
fun EventPalette.colorsOf(event: CalendarEvent, now: LocalDateTime, catalog: CalendarCatalog?): EventColorVariant {
    if (event.isInProgress(now)) return inProgress
    catalog?.get(event.calendarId)?.colorKey?.let { key -> variants.getOrNull(key.poolIndex)?.let { return it } }
    return when (event) {
        is CalendarEvent.Lesson, is CalendarEvent.UserEvent -> colorVariantFor(event.colorVariantKey())
        is CalendarEvent.Exam -> exam
        is CalendarEvent.AssignmentDeadline -> deadline
        is CalendarEvent.Appointment -> appointment
        is CalendarEvent.LibraryReservation -> library
    }
}

/** [colorsOf] with the screen's palette and calendars. */
@Composable
@ReadOnlyComposable
fun CalendarEvent.colorsFor(now: LocalDateTime): EventColorVariant =
    LocalEventPalette.current.colorsOf(this, now, LocalCalendarCatalog.current)

/** "HH:MM–HH:MM", collapsed to a single "HH:MM" for point-in-time events such as deadlines. */
fun CalendarEvent.formatTimeRange(): String =
    if (isPointInTime) start.formatHm()
    else "%s–%s".format(start.formatHm(), end.formatHm())

/** [formatTimeRange], or "Tutto il giorno" for an event that fills its day. */
@Composable
@ReadOnlyComposable
fun CalendarEvent.timeLabel(): String =
    if (isAllDay) stringResource(R.string.calendar_all_day) else formatTimeRange()

/** "HH:MM"; the end of a day piece, [LocalTime.MAX], reads as the midnight it runs to. */
internal fun LocalTime.formatHm(): String =
    if (this == LocalTime.MAX) "00:00" else "%02d:%02d".format(hour, minute)
