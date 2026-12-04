package it.attendance100.mybicocca.data.mapper.calendar

import it.attendance100.mybicocca.data.calendar.CalendarFormats
import it.attendance100.mybicocca.data.local.calendar.user.CalendarFolderEntity
import it.attendance100.mybicocca.data.local.calendar.user.CalendarSettingsEntity
import it.attendance100.mybicocca.data.local.calendar.user.UserCalendarEntity
import it.attendance100.mybicocca.data.local.calendar.user.UserEventEntity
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
import java.time.LocalDate

private const val EX_DATE_DELIMITER = ","

private fun Long.instant(): Instant = Instant.ofEpochMilli(this)

internal fun UserCalendarEntity.toDomain() = UserCalendar(
    accountId = AccountId(accountId),
    id = CalendarId(id),
    kind = CalendarKind(kind),
    name = name,
    description = description,
    ownerId = ownerId,
    origin = if (originFileName == null && originIcsName == null && originProdId == null &&
        originCopiedFrom == null && originImportedAt == null
    ) {
        null
    } else {
        CalendarOrigin(originFileName, originIcsName, originProdId, originCopiedFrom, originImportedAt?.instant())
    },
    createdAt = createdAt.instant(),
    updatedAt = updatedAt.instant(),
    deletedAt = deletedAt?.instant(),
)

internal fun UserCalendar.toEntity() = UserCalendarEntity(
    accountId = accountId.value,
    id = id.value,
    kind = kind.value,
    name = name,
    description = description,
    ownerId = ownerId,
    originFileName = origin?.fileName,
    originIcsName = origin?.icsName,
    originProdId = origin?.prodId,
    originCopiedFrom = origin?.copiedFrom,
    originImportedAt = origin?.importedAt?.toEpochMilli(),
    createdAt = createdAt.toEpochMilli(),
    updatedAt = updatedAt.toEpochMilli(),
    deletedAt = deletedAt?.toEpochMilli(),
)

/** An unknown colour name reads as the default colour. */
internal fun CalendarSettingsEntity.toDomain() = CalendarSettings(
    accountId = AccountId(accountId),
    calendarId = CalendarId(calendarId),
    colorKey = CalendarColorKey.fromKey(colorKey),
    visible = visible,
    folderId = folderId,
    sortOrder = sortOrder,
    updatedAt = updatedAt.instant(),
)

internal fun CalendarSettings.toEntity() = CalendarSettingsEntity(
    accountId = accountId.value,
    calendarId = calendarId.value,
    colorKey = colorKey?.key,
    visible = visible,
    folderId = folderId,
    sortOrder = sortOrder,
    updatedAt = updatedAt.toEpochMilli(),
)

internal fun CalendarFolderEntity.toDomain() = CalendarFolder(
    accountId = AccountId(accountId),
    id = id,
    name = name,
    sortOrder = sortOrder,
    collapsed = collapsed,
    createdAt = createdAt.instant(),
    updatedAt = updatedAt.instant(),
    deletedAt = deletedAt?.instant(),
)

internal fun CalendarFolder.toEntity() = CalendarFolderEntity(
    accountId = accountId.value,
    id = id,
    name = name,
    sortOrder = sortOrder,
    collapsed = collapsed,
    createdAt = createdAt.toEpochMilli(),
    updatedAt = updatedAt.toEpochMilli(),
    deletedAt = deletedAt?.toEpochMilli(),
)

/**
 * Rows are only ever written by [toEntity], so their dates and times parse; a timed row whose
 * times were lost reads as all-day rather than failing the whole query.
 */
internal fun UserEventEntity.toDomain(): UserEventSeries {
    val start = LocalDate.parse(startDate)
    val startAt = CalendarFormats.parseTime(startTime)
    val endAt = CalendarFormats.parseTime(endTime)
    val timed = !allDay && startAt != null && endAt != null
    return UserEventSeries(
        accountId = AccountId(accountId),
        id = id,
        calendarId = CalendarId(calendarId),
        uid = uid,
        title = title,
        notes = notes,
        location = location,
        url = url,
        course = if (courseActivityCode != null && courseName != null) CourseLink(courseActivityCode, courseName) else null,
        startDate = start,
        endDate = CalendarFormats.parseDate(endDate) ?: start,
        allDay = !timed,
        startTime = startAt.takeIf { timed },
        endTime = endAt.takeIf { timed },
        timeZone = timeZone,
        rrule = rrule,
        exDates = exDates.split(EX_DATE_DELIMITER).mapNotNull(CalendarFormats::parseDate),
        lastDate = CalendarFormats.parseDate(lastDate),
        seriesId = seriesId,
        recurrenceDate = CalendarFormats.parseDate(recurrenceDate),
        status = UserEventStatus(status),
        sequence = sequence,
        createdAt = createdAt.instant(),
        updatedAt = updatedAt.instant(),
        deletedAt = deletedAt?.instant(),
    )
}

internal fun UserEventSeries.toEntity() = UserEventEntity(
    accountId = accountId.value,
    id = id,
    calendarId = calendarId.value,
    uid = uid,
    title = title,
    notes = notes,
    location = location,
    url = url,
    courseActivityCode = course?.activityCode,
    courseName = course?.name,
    startDate = startDate.toString(),
    endDate = endDate.toString(),
    allDay = allDay,
    startTime = startTime?.let(CalendarFormats::formatTime),
    endTime = endTime?.let(CalendarFormats::formatTime),
    timeZone = timeZone,
    rrule = rrule,
    exDates = exDates.distinct().sorted().joinToString(EX_DATE_DELIMITER),
    lastDate = lastDate?.toString(),
    seriesId = seriesId,
    recurrenceDate = recurrenceDate?.toString().orEmpty(),
    status = status.value,
    sequence = sequence,
    createdAt = createdAt.toEpochMilli(),
    updatedAt = updatedAt.toEpochMilli(),
    deletedAt = deletedAt?.toEpochMilli(),
)
