package it.attendance100.mybicocca.data.mapper.calendar

import it.attendance100.mybicocca.data.local.calendar.CalendarEventDiscriminator
import it.attendance100.mybicocca.data.local.calendar.CalendarEventEntity
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.EventLocation
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime

/** Separator used to persist string lists (teacher names) in a single text column. */
private const val LIST_DELIMITER = "\n"

/**
 * Maps a domain event to its Room row under [accountId], or null for events that are never
 * materialized: only lessons, bookings and public exam dates are cached in calendar_events, while
 * the other sources (deadlines, appointments, library seats) are merged in at observe time from
 * their own stores, which remain their single source of truth.
 */
fun CalendarEvent.toEntity(accountId: AccountId): CalendarEventEntity? {
    val base = CalendarEventEntity(
        id = id.value,
        accountId = accountId.value,
        scope = scope.key,
        source = source.code,
        discriminator = "",
        date = date.toString(),
        startTime = start.toString(),
        endTime = end.toString(),
        title = title,
        shortLabel = shortLabel,
        room = location?.room,
        building = location?.building,
        mapsUrl = location?.mapsUrl,
        status = status.name,
        notes = notes,
        activityCode = activityCode,
        subjectCode = null,
        teachersCsv = null,
        cfu = null,
        examTypeLabel = null,
        bookingPosition = null,
        bookedAt = null,
        cancellableUntil = null,
    )
    return when (this) {
        is CalendarEvent.Lesson -> base.copy(
            discriminator = CalendarEventDiscriminator.LESSON,
            subjectCode = subjectCode,
            teachersCsv = teachers.joinToString(LIST_DELIMITER).takeIf { it.isNotEmpty() },
            cfu = cfu,
        )
        is CalendarEvent.Exam -> base.copy(
            discriminator = CalendarEventDiscriminator.EXAM,
            examTypeLabel = examTypeLabel,
            bookingPosition = bookingPosition,
            bookedAt = bookedAt?.toString(),
            cancellableUntil = cancellableUntil?.toString(),
        )
        is CalendarEvent.PublicExam -> base.copy(
            discriminator = CalendarEventDiscriminator.PUBLIC_EXAM,
            // An exam date with no time keeps the column empty: midnight would read as a time.
            startTime = time?.toString().orEmpty(),
            endTime = time?.toString().orEmpty(),
            teachersCsv = teachers.joinToString(LIST_DELIMITER).takeIf { it.isNotEmpty() },
            examTypeLabel = examType,
            programId = programId,
            activityId = activityId,
            callId = callId,
            enrolFrom = enrolFrom?.toString(),
            enrolTo = enrolTo?.toString(),
        )
        is CalendarEvent.AssignmentDeadline,
        is CalendarEvent.Appointment,
        is CalendarEvent.LibraryReservation,
        is CalendarEvent.MensaOrder,
        -> null
    }
}

/**
 * Rehydrates a Room row into the domain subtype its discriminator selects. Defensive on
 * purpose: rows with unparseable date/time columns, an unknown scope or an unknown discriminator
 * yield null and are dropped from the stream instead of crashing it, and an unrecognized status
 * falls back to confirmed.
 */
fun CalendarEventEntity.toDomain(): CalendarEvent? {
    val location = if (room != null || building != null || mapsUrl != null) {
        EventLocation(room = room, building = building, mapsUrl = mapsUrl)
    } else null
    val statusEnum = runCatching { EventStatus.valueOf(status) }.getOrDefault(EventStatus.CONFIRMED)
    val date = runCatching { LocalDate.parse(date) }.getOrNull() ?: return null
    val scope = CalendarScope.parse(scope) ?: return null
    val eventId = CalendarEventId(id)
    val teachers = teachersCsv?.split(LIST_DELIMITER).orEmpty().filter { it.isNotBlank() }
    if (discriminator == CalendarEventDiscriminator.PUBLIC_EXAM) {
        return CalendarEvent.PublicExam(
            id = eventId,
            scope = scope,
            date = date,
            title = title,
            shortLabel = shortLabel,
            notes = notes,
            activityCode = activityCode,
            programId = programId ?: return null,
            activityId = activityId ?: return null,
            callId = callId ?: return null,
            time = startTime.takeIf { it.isNotEmpty() }?.let { runCatching { LocalTime.parse(it) }.getOrNull() },
            examType = examTypeLabel,
            enrolFrom = enrolFrom?.let { runCatching { LocalDate.parse(it) }.getOrNull() },
            enrolTo = enrolTo?.let { runCatching { LocalDate.parse(it) }.getOrNull() },
            teachers = teachers,
        )
    }
    val start = runCatching { LocalTime.parse(startTime) }.getOrNull() ?: return null
    val end = runCatching { LocalTime.parse(endTime) }.getOrNull() ?: return null
    return when (discriminator) {
        CalendarEventDiscriminator.LESSON -> CalendarEvent.Lesson(
            id = eventId,
            scope = scope,
            date = date,
            start = start,
            end = end,
            title = title,
            shortLabel = shortLabel,
            location = location,
            status = statusEnum,
            notes = notes,
            activityCode = activityCode,
            subjectCode = subjectCode,
            teachers = teachers,
            cfu = cfu,
        )
        CalendarEventDiscriminator.EXAM -> CalendarEvent.Exam(
            id = eventId,
            scope = scope,
            date = date,
            start = start,
            end = end,
            title = title,
            shortLabel = shortLabel,
            location = location,
            status = statusEnum,
            notes = notes,
            activityCode = activityCode,
            examTypeLabel = examTypeLabel,
            bookingPosition = bookingPosition,
            bookedAt = bookedAt?.let { runCatching { LocalDateTime.parse(it) }.getOrNull() },
            cancellableUntil = cancellableUntil?.let { runCatching { LocalDate.parse(it) }.getOrNull() },
        )
        else -> null
    }
}

/** The first [limit] events of [events], in the order given. */
fun upcomingEvents(events: List<CalendarEvent>, limit: Int): List<CalendarEvent> = events.take(limit)
