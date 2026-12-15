package it.attendance100.mybicocca.data.mapper.calendar

import it.attendance100.mybicocca.core.text.SnapshotText
import it.attendance100.mybicocca.data.esse3public.PublicExamRow
import it.attendance100.mybicocca.data.local.elearning.deadline.DeadlineEntity
import it.attendance100.mybicocca.domain.model.appointment.AppointmentReservation
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.EventLocation
import it.attendance100.mybicocca.domain.model.calendar.EventSource
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.exam.BookedExam
import it.attendance100.mybicocca.domain.model.exam.ExamCallKey
import it.attendance100.mybicocca.domain.model.exam.ExamCallType
import it.attendance100.mybicocca.domain.model.exam.ExamType
import it.attendance100.mybicocca.domain.model.library.LibraryReservation
import it.attendance100.mybicocca.domain.model.library.LibraryReservationState
import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId
import it.attendance100.mybicocca.domain.model.mensa.MensaReservation

/**
 * Esse3 gives the exam's start instant but no duration; a nominal two-hour block keeps the
 * event readable on the timeline without pretending to know the real end.
 */
private const val NOMINAL_EXAM_DURATION_HOURS = 2L

/**
 * Namespaced calendar id of the exam event mapped from this call identity.
 */
fun examCalendarEventId(key: ExamCallKey): CalendarEventId =
    CalendarEventId.ofBooking(key.courseOfStudyId.toLong(), key.activityId.toLong(), key.callId.toLong())

/**
 * Maps a booked Esse3 exam call to a calendar event, or null when Esse3 omits the date-time
 * or any usable title. The id derives from the (course of study, activity, call) key triple;
 * the title prefers the activity description over the call description; the end time is the
 * nominal exam block, clamped to 23:59 when it would spill past midnight.
 *
 * Bookings carry no activity code, but name the transcript row they were made on (`adsceId`):
 * the code is looked up in [activityCodeByTranscriptRow], which is what lets exam events
 * deep-link to their e-learning course.
 */
fun BookedExam.toCalendarEvent(
    scope: CalendarScope,
    activityCodeByTranscriptRow: Map<Long, String>,
): CalendarEvent.Exam? {
    val startDateTime = examDateTime ?: return null
    val title = activityDescription?.takeIf { it.isNotBlank() }
        ?: examCallDescription?.takeIf { it.isNotBlank() }
        ?: return null
    val start = startDateTime.toLocalTime()
    val end = startDateTime.plusHours(NOMINAL_EXAM_DURATION_HOURS)
        .takeIf { it.toLocalDate() == startDateTime.toLocalDate() }
        ?.toLocalTime()
        ?: LocalTime.of(23, 59)
    val location = if (classroomDescription != null || buildingDescription != null) {
        EventLocation(room = classroomDescription, building = buildingDescription)
    } else null
    return CalendarEvent.Exam(
        id = examCalendarEventId(key),
        scope = scope,
        date = startDateTime.toLocalDate(),
        start = start,
        end = end,
        title = title,
        shortLabel = shortLabelFor(title),
        location = location,
        status = EventStatus.CONFIRMED,
        notes = studentNote,
        activityCode = activityChoiceId?.let(activityCodeByTranscriptRow::get),
        examTypeLabel = examTypeLabel(),
        bookingPosition = position,
        bookedAt = bookingDate,
        cancellableUntil = cancellableUntil,
    )
}

/**
 * Italian display label for the exam kind: the mode (preferring Esse3's own description over
 * one derived from the exam type) plus a partial-call marker, dot-separated; null when
 * neither is known.
 */
private fun BookedExam.examTypeLabel(): String? {
    val mode = examModeDescription?.takeIf { it.isNotBlank() } ?: when (examType) {
        ExamType.Written -> "Scritto"
        ExamType.Oral -> "Orale"
        ExamType.WrittenAndOralJoint, ExamType.WrittenAndOralSeparate -> "Scritto e orale"
        ExamType.Unknown -> null
    }
    val partial = "Prova parziale".takeIf { callType == ExamCallType.Partial }
    return listOfNotNull(partial, mode).joinToString(" · ").takeIf { it.isNotBlank() }
}

/**
 * Moodle names action events `"<activity> è in scadenza"` / `"<activity> is due"`; the
 * calendar card already says it's a deadline, so the suffix is just noise.
 */
private val DeadlineTitleSuffixes = listOf(" è in scadenza", " is due")

/**
 * Maps a cached e-learning deadline to a calendar event of [scope], or null for non-assignment kinds:
 * only assignment deadlines surface on the calendar. The due instant converts to wall-clock
 * time in [zone] and becomes a point-in-time event (start equals end); the Moodle title
 * suffix is stripped unless doing so would leave the title blank.
 */
fun DeadlineEntity.toCalendarEvent(scope: CalendarScope, zone: ZoneId): CalendarEvent.AssignmentDeadline? {
    if (kind != DeadlineEntity.Kind.ASSIGNMENT) return null
    val dueAt = Instant.ofEpochMilli(dueAtMs).atZone(zone)
    val cleanTitle = DeadlineTitleSuffixes
        .fold(title.trim()) { acc, suffix -> acc.removeSuffix(suffix) }
        .ifBlank { title }
    return CalendarEvent.AssignmentDeadline(
        id = CalendarEventId.of(EventSource.DEADLINE, eventId.toString()),
        scope = scope,
        date = dueAt.toLocalDate(),
        start = dueAt.toLocalTime(),
        end = dueAt.toLocalTime(),
        title = cleanTitle,
        shortLabel = shortLabelFor(cleanTitle),
        status = EventStatus.CONFIRMED,
        activityCode = null,
        courseId = courseId,
        assignmentId = instanceId,
    )
}

/**
 * Maps a planning-portal reservation to a calendar event of the account's folder: the
 * reservation store is device-local, not per career. The office doubles as the location: area
 * name as building, street address as room.
 */
fun AppointmentReservation.toCalendarEvent(scope: CalendarScope): CalendarEvent.Appointment =
    CalendarEvent.Appointment(
        id = CalendarEventId.of(EventSource.APPOINTMENT, code),
        scope = scope,
        date = start.toLocalDate(),
        start = start.toLocalTime(),
        end = end.toLocalTime(),
        title = serviceName,
        shortLabel = shortLabelFor(serviceName),
        location = if (areaName != null || areaAddress != null) {
            EventLocation(room = areaAddress, building = areaName)
        } else null,
        status = EventStatus.CONFIRMED,
        notes = null,
        serviceGroup = serviceGroup,
        webConferenceUrl = webConferenceUrl,
    )

/**
 * Maps an Affluences seat reservation to a calendar event of the account's folder, or null for
 * cancelled reservations. The library doubles as the location: secondary name as building,
 * seat as room.
 */
fun LibraryReservation.toCalendarEvent(scope: CalendarScope): CalendarEvent.LibraryReservation? {
    if (state == LibraryReservationState.Cancelled) return null
    return CalendarEvent.LibraryReservation(
        id = CalendarEventId.of(EventSource.LIBRARY, reservationId.toString()),
        scope = scope,
        date = start.toLocalDate(),
        start = start.toLocalTime(),
        end = end.toLocalTime(),
        title = libraryName,
        shortLabel = shortLabelFor(libraryName),
        location = EventLocation(room = seatName, building = librarySecondaryName),
        status = EventStatus.CONFIRMED,
        notes = note,
        seatName = seatName,
    )
}

/**
 * Maps a take-away canteen order to a calendar event of the account's folder at its pickup slot,
 * or null for one cancelled, already collected, or with no date. The slot's time is read from the
 * shift name ("Pranzo (11:45 - 14:30)"); without one the order fills its day.
 */
fun MensaReservation.toCalendarEvent(scope: CalendarScope): CalendarEvent.MensaOrder? {
    val day = date ?: return null
    if (provided || !(active || deletable)) return null
    val times = shiftName?.let { MensaSlotTime.find(it) }
    val start = times?.groupValues?.get(1)?.let(::parseSlotTime)
    val end = times?.groupValues?.get(2)?.takeIf { it.isNotEmpty() }?.let(::parseSlotTime)
    val title = canteenName?.takeIf { it.isNotBlank() } ?: menuName?.takeIf { it.isNotBlank() } ?: mealTypeName.orEmpty()
    return CalendarEvent.MensaOrder(
        id = CalendarEventId.of(EventSource.MENSA, id.toString()),
        scope = scope,
        date = day,
        start = start ?: LocalTime.MIDNIGHT,
        end = end?.takeIf { start != null && it > start } ?: start ?: LocalTime.MIDNIGHT,
        title = title,
        shortLabel = shortLabelFor(title),
        location = deliveryAddress?.takeIf { it.isNotBlank() }?.let { EventLocation(room = null, building = it) },
        status = EventStatus.CONFIRMED,
        notes = code.takeIf { it.isNotBlank() },
        timed = start != null,
        mealName = mealTypeName?.takeIf { it.isNotBlank() },
        dishes = dishes.map { it.name },
        statusLabel = statusDescription,
    )
}

private val MensaSlotTime = Regex("""(\d{1,2}:\d{2})(?:\s*-\s*(\d{1,2}:\d{2}))?""")

private fun parseSlotTime(text: String): LocalTime? {
    val (hour, minute) = text.split(':').map { it.toIntOrNull() ?: return null }
    return runCatching { LocalTime.of(hour, minute) }.getOrNull()
}

/**
 * An exam date of the public listing as an all-day event of [scope], titled by the folder's own
 * name for the course when it has one. The notes say the kind of exam and its time, "Scritto · ore
 * 09:00", as Esse3 words the kind.
 */
fun PublicExamRow.toCalendarEvent(scope: CalendarScope, courseName: String?): CalendarEvent.PublicExam {
    val title = courseName?.takeIf { it.isNotBlank() } ?: SnapshotText.name(name)
    return CalendarEvent.PublicExam(
        id = CalendarEventId("pubexam_${cdsId}_${adId}_${appId}_$appLogId"),
        scope = scope,
        date = date,
        title = title,
        shortLabel = shortLabelFor(title),
        notes = listOfNotNull(type, time?.let { "ore %02d:%02d".format(it.hour, it.minute) }).joinToString(" · ").ifEmpty { null },
        activityCode = code,
        programId = cdsId,
        activityId = adId,
        callId = appId,
        time = time,
        examType = type,
        enrolFrom = enrolFrom,
        enrolTo = enrolTo,
        teachers = teachers.map(SnapshotText::name),
    )
}
