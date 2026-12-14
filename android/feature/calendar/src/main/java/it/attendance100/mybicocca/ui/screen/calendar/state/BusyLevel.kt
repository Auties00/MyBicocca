package it.attendance100.mybicocca.ui.screen.calendar.state

import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.isAllDay
import it.attendance100.mybicocca.ui.screen.calendar.ext.durationMinutes

/** Buckets of a day's total scheduled hours, driving the strength of the month grid's heat tint. */
enum class BusyLevel { NONE, LIGHT, MODERATE, HEAVY, FULL }

/**
 * How booked a day of [events] is. Scheduled hours decide the level, overlaps included; a day
 * holding only point-in-time events (a deadline) still counts as light, while all-day events
 * take no hours and alone leave the day free.
 */
fun busyLevelOf(events: List<CalendarEvent>): BusyLevel {
    val timed = events.filterNot { it.isAllDay }
    if (timed.isEmpty()) return BusyLevel.NONE
    val hours = timed.sumOf { it.durationMinutes() } / 60f
    return when {
        hours <= 2f -> BusyLevel.LIGHT
        hours <= 4f -> BusyLevel.MODERATE
        hours <= 6f -> BusyLevel.HEAVY
        else -> BusyLevel.FULL
    }
}
