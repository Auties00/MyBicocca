package it.attendance100.mybicocca.data.mapper.calendar

import it.attendance100.mybicocca.data.calendar.OccurrencePiece
import it.attendance100.mybicocca.data.calendar.Occurrences
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.EventLocation
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.calendar.UserEventSeries
import it.attendance100.mybicocca.domain.model.calendar.UserEventStatus
import it.attendance100.mybicocca.domain.model.career.CareerId
import java.time.LocalDate

/**
 * The calendar entries of the student's events [rows] on the days [start]..[end], one per day
 * each occurrence falls on, attributed to [careerId].
 */
internal fun userCalendarEvents(
    rows: List<UserEventSeries>,
    careerId: CareerId,
    start: LocalDate,
    end: LocalDate,
): List<CalendarEvent.UserEvent> = Occurrences.pieces(rows, start, end).map { it.toCalendarEvent(careerId) }

/**
 * The first [limit] university events of [events], sorted as merged, and beside them each of the
 * student's series once, at its next occurrence that is not cancelled. Personal events count
 * apart, so a busy calendar of the student's own never pushes lessons and exams out of the window.
 */
internal fun upcomingEvents(events: List<CalendarEvent>, limit: Int): List<CalendarEvent> {
    val (personal, university) = events.partition { it is CalendarEvent.UserEvent }
    val series = personal.filterIsInstance<CalendarEvent.UserEvent>()
        .filter { it.status != EventStatus.CANCELLED }
        .distinctBy { it.seriesId }
    return university.take(limit) + series.take(limit)
}

/** One day of an occurrence as a calendar entry; tentative and unknown statuses show as confirmed. */
internal fun OccurrencePiece.toCalendarEvent(careerId: CareerId): CalendarEvent.UserEvent {
    val row = occurrence.series
    // As in Occurrences: a row is a changed occurrence only with both of these.
    val replaced = row.recurrenceDate?.takeIf { row.seriesId != null }
    return CalendarEvent.UserEvent(
        id = id,
        careerId = careerId,
        date = date,
        start = start,
        end = end,
        title = row.title,
        shortLabel = shortLabelFor(row.title),
        location = row.location?.let { EventLocation(room = it, building = null) },
        status = if (row.status == UserEventStatus.CANCELLED) EventStatus.CANCELLED else EventStatus.CONFIRMED,
        notes = row.notes,
        activityCode = row.course?.activityCode,
        calendarId = row.calendarId,
        seriesId = if (replaced != null) row.seriesId!! else row.id,
        rowId = row.id,
        occurrenceId = occurrence.eventId,
        occurrenceDate = replaced ?: occurrence.startDate,
        allDay = allDay,
        recurring = occurrence.recurring,
        continuesBefore = continuesBefore,
        continuesAfter = continuesAfter,
        firstDate = occurrence.startDate,
        lastDate = occurrence.endDate,
        startTime = row.startTime.takeUnless { occurrence.allDay },
        endTime = row.endTime.takeUnless { occurrence.allDay },
        url = row.url,
        courseName = row.course?.name,
    )
}
