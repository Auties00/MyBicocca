package it.attendance100.mybicocca.data.calendar.bundle

import it.attendance100.mybicocca.data.calendar.CalendarFormats
import it.attendance100.mybicocca.data.calendar.RecurrenceExpander
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarFolder
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarKind
import it.attendance100.mybicocca.domain.model.calendar.CalendarOrigin
import it.attendance100.mybicocca.domain.model.calendar.CalendarSettings
import it.attendance100.mybicocca.domain.model.calendar.CourseLink
import it.attendance100.mybicocca.domain.model.calendar.UserCalendar
import it.attendance100.mybicocca.domain.model.calendar.UserEventSeries
import it.attendance100.mybicocca.domain.model.calendar.UserEventStatus
import java.time.Instant

// Between bundle records and the domain. Records reach these mappers already validated by
// CalendarBundleCodec, so the parses below cannot fail on them.

private fun instant(value: String): Instant = requireNotNull(CalendarFormats.parseInstant(value)) { "bad instant $value" }

private fun Instant.text() = CalendarFormats.formatInstant(this)

fun BundleFolder.toDomain(accountId: AccountId) = CalendarFolder(
    accountId = accountId,
    id = id,
    name = name,
    sortOrder = sortOrder,
    collapsed = collapsed,
    createdAt = instant(createdAt),
    updatedAt = instant(updatedAt),
    deletedAt = deletedAt?.let(::instant),
)

fun CalendarFolder.toBundle() = BundleFolder(
    id = id,
    name = name,
    sortOrder = sortOrder,
    collapsed = collapsed,
    createdAt = createdAt.text(),
    updatedAt = updatedAt.text(),
    deletedAt = deletedAt?.text(),
)

fun BundleCalendar.toDomain(accountId: AccountId) = UserCalendar(
    accountId = accountId,
    id = CalendarId(id),
    kind = CalendarKind(kind),
    name = name,
    description = description,
    ownerId = ownerId,
    origin = origin?.let {
        CalendarOrigin(
            fileName = it.fileName,
            icsName = it.icsName,
            prodId = it.prodId,
            copiedFrom = it.copiedFrom,
            importedAt = it.importedAt?.let(::instant),
        )
    },
    createdAt = instant(createdAt),
    updatedAt = instant(updatedAt),
    deletedAt = deletedAt?.let(::instant),
)

fun UserCalendar.toBundle() = BundleCalendar(
    id = id.value,
    kind = kind.value,
    name = name,
    description = description,
    ownerId = ownerId,
    origin = origin?.let {
        BundleOrigin(
            fileName = it.fileName,
            icsName = it.icsName,
            prodId = it.prodId,
            copiedFrom = it.copiedFrom,
            importedAt = it.importedAt?.text(),
        )
    },
    createdAt = createdAt.text(),
    updatedAt = updatedAt.text(),
    deletedAt = deletedAt?.text(),
)

fun BundleSettings.toDomain(accountId: AccountId) = CalendarSettings(
    accountId = accountId,
    calendarId = CalendarId(calendarId),
    colorKey = CalendarColorKey.fromKey(colorKey),
    visible = visible,
    folderId = folderId,
    sortOrder = sortOrder,
    updatedAt = instant(updatedAt),
)

fun CalendarSettings.toBundle() = BundleSettings(
    calendarId = calendarId.value,
    colorKey = colorKey?.key,
    visible = visible,
    folderId = folderId,
    sortOrder = sortOrder,
    updatedAt = updatedAt.text(),
)

/** The event as stored, with its last day computed from the rule. */
fun BundleEvent.toDomain(accountId: AccountId): UserEventSeries {
    val start = requireNotNull(CalendarFormats.parseDate(startDate))
    val end = requireNotNull(CalendarFormats.parseDate(endDate))
    return UserEventSeries(
        accountId = accountId,
        id = id,
        calendarId = CalendarId(calendarId),
        uid = uid ?: UserEventSeries.uidFor(id),
        title = title,
        notes = notes,
        location = location,
        url = url,
        course = course?.let { CourseLink(it.activityCode, it.name) },
        startDate = start,
        endDate = end,
        allDay = allDay,
        startTime = if (allDay) null else CalendarFormats.parseTime(startTime),
        endTime = if (allDay) null else CalendarFormats.parseTime(endTime ?: startTime),
        timeZone = timeZone,
        rrule = rrule,
        exDates = exDates.mapNotNull(CalendarFormats::parseDate).distinct().sorted(),
        lastDate = RecurrenceExpander.lastDate(start, end, rrule),
        seriesId = seriesId,
        recurrenceDate = CalendarFormats.parseDate(recurrenceDate),
        status = UserEventStatus(status),
        sequence = sequence,
        createdAt = instant(createdAt),
        updatedAt = instant(updatedAt),
        deletedAt = deletedAt?.let(::instant),
    )
}

fun UserEventSeries.toBundle() = BundleEvent(
    id = id,
    calendarId = calendarId.value,
    uid = uid,
    title = title,
    notes = notes,
    location = location,
    url = url,
    course = course?.let { BundleCourse(it.activityCode, it.name) },
    startDate = startDate.toString(),
    endDate = endDate.toString(),
    allDay = allDay,
    startTime = startTime?.let(CalendarFormats::formatTime),
    endTime = endTime?.let(CalendarFormats::formatTime),
    timeZone = timeZone,
    rrule = rrule,
    exDates = exDates.map { it.toString() },
    seriesId = seriesId,
    recurrenceDate = recurrenceDate?.toString(),
    status = status.value,
    sequence = sequence,
    createdAt = createdAt.text(),
    updatedAt = updatedAt.text(),
    deletedAt = deletedAt?.text(),
)
