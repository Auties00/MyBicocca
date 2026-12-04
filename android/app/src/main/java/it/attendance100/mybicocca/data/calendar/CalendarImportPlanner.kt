package it.attendance100.mybicocca.data.calendar

import it.attendance100.mybicocca.data.calendar.ics.IcsEvent
import it.attendance100.mybicocca.data.calendar.ics.IcsParseResult
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.ImportDuplicate
import it.attendance100.mybicocca.domain.model.calendar.ImportPlan
import it.attendance100.mybicocca.domain.model.calendar.ImportSource
import it.attendance100.mybicocca.domain.model.calendar.UserEventSeries
import it.attendance100.mybicocca.domain.model.calendar.UserEventStatus
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.util.UUID

/** A lesson or exam the student already sees, for spotting imported copies of it. */
data class SystemEventKey(
    val id: CalendarEventId,
    val title: String,
    val date: LocalDate,
    val start: LocalTime,
    val end: LocalTime,
)

/**
 * Spots imported events that repeat a university event, as when the student imports the
 * university's own timetable file, whose UIDs are not the app's.
 */
object ContentDedupe {

    private val SPACES = Regex("""\s+""")

    fun normalizeTitle(title: String) = title.trim().lowercase().replace(SPACES, " ")

    /**
     * The first of [system] with the same day, start, end and title as [event]. Only single-day
     * timed events that do not repeat are compared.
     */
    fun match(event: IcsEvent, system: List<SystemEventKey>): CalendarEventId? {
        if (event.allDay || event.rrule != null || event.startDate != event.endDate) return null
        val start = event.startTime ?: return null
        val title = normalizeTitle(event.title)
        return system.firstOrNull {
            it.date == event.startDate && it.start == start && it.end == event.endTime && normalizeTitle(it.title) == title
        }?.id
    }
}

/**
 * Works out what importing a read iCalendar file into one calendar does, matching the file's
 * events with the calendar's by UID and changed day.
 *
 * A matched event is replaced when the file's copy is newer: a higher SEQUENCE, or the same one and
 * a LAST-MODIFIED after the stored copy's last change. A deleted event comes back only then too. A
 * cancelled event the calendar does not have is left out. Importing the same file twice changes
 * nothing the second time.
 */
class CalendarImportPlanner(private val newId: () -> String = { UUID.randomUUID().toString() }) {

    /**
     * @param existing The target calendar's events, deleted ones included; empty for a new calendar.
     * @param systemEvents The university events loaded for the file's dates, best effort.
     */
    fun plan(
        accountId: AccountId,
        fileName: String,
        parsed: IcsParseResult,
        target: CalendarId,
        existing: List<UserEventSeries>,
        systemEvents: List<SystemEventKey>,
        now: Instant,
    ): ImportPlan {
        val stored = existing.filter { it.calendarId == target }.associateBy { it.uid to it.recurrenceDate }
        val incoming = LinkedHashMap<Pair<String, LocalDate?>, IcsEvent>()
        for (event in parsed.events) {
            val key = event.uid to event.recurrenceDate
            val earlier = incoming[key]
            if (earlier == null || newer(event, earlier.sequence, earlier.lastModified)) incoming[key] = event
        }
        val seriesIds = stored.values.filter { !it.isOverride }.associateTo(mutableMapOf()) { it.uid to it.id }

        val inserts = mutableListOf<UserEventSeries>()
        val updates = mutableListOf<UserEventSeries>()
        val duplicates = mutableListOf<ImportDuplicate>()
        var unchanged = 0
        var stale = 0
        var cancelled = 0
        // Series before their changed occurrences, so those can point at them.
        for (event in incoming.values.sortedBy { it.recurrenceDate != null }) {
            val current = stored[event.uid to event.recurrenceDate]
            if (current == null) {
                if (event.status == UserEventStatus.CANCELLED.value) {
                    cancelled++
                    continue
                }
                val series = event.toSeries(accountId, newId(), target, seriesIds[event.uid], now)
                if (!series.isOverride) seriesIds[event.uid] = series.id
                val match = ContentDedupe.match(event, systemEvents)
                if (match != null) duplicates += ImportDuplicate(series, match) else inserts += series
                continue
            }
            val candidate = event.toSeries(accountId, current.id, target, current.seriesId ?: seriesIds[event.uid], now)
                .copy(course = current.course, createdAt = current.createdAt)
            val isNewer = newer(event, current.sequence, current.updatedAt)
            when {
                current.deletedAt != null && !isNewer -> stale++
                current.deletedAt == null && sameContent(current, candidate) -> unchanged++
                isNewer -> updates += candidate.copy(updatedAt = maxOf(now, current.updatedAt.plusMillis(1)))
                else -> stale++
            }
        }
        return ImportPlan(
            source = ImportSource(
                fileName = fileName,
                calendarName = parsed.calendar.name,
                prodId = parsed.calendar.prodId,
                colorKey = parsed.calendar.colorKey,
                truncated = parsed.truncated,
            ),
            calendarId = target,
            inserts = inserts,
            updates = updates,
            duplicates = duplicates,
            unchanged = unchanged,
            stale = stale,
            skipped = parsed.skipped.copy(cancelled = parsed.skipped.cancelled + cancelled),
            warnings = parsed.warnings,
        )
    }

    private fun newer(event: IcsEvent, sequence: Int, changedAt: Instant?): Boolean = when {
        event.sequence != sequence -> event.sequence > sequence
        else -> event.lastModified != null && changedAt != null && event.lastModified > changedAt
    }

    private fun sameContent(a: UserEventSeries, b: UserEventSeries) = a.copy(
        sequence = b.sequence,
        seriesId = b.seriesId,
        lastDate = b.lastDate,
        updatedAt = b.updatedAt,
        createdAt = b.createdAt,
        course = b.course,
    ) == b

    private fun IcsEvent.toSeries(
        accountId: AccountId,
        id: String,
        calendarId: CalendarId,
        seriesId: String?,
        now: Instant,
    ) = UserEventSeries(
        accountId = accountId,
        id = id,
        calendarId = calendarId,
        uid = uid,
        title = title,
        notes = notes,
        location = location,
        url = url,
        startDate = startDate,
        endDate = endDate,
        allDay = allDay,
        startTime = startTime,
        endTime = endTime,
        rrule = rrule,
        exDates = exDates,
        lastDate = RecurrenceExpander.lastDate(startDate, endDate, rrule),
        seriesId = seriesId.takeIf { recurrenceDate != null },
        recurrenceDate = recurrenceDate,
        status = UserEventStatus(status),
        sequence = sequence,
        createdAt = now,
        updatedAt = now,
    )
}
