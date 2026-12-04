package it.attendance100.mybicocca.data.local.calendar.user

import it.attendance100.mybicocca.data.calendar.StoredChanges
import it.attendance100.mybicocca.data.calendar.UserCalendarStorage
import it.attendance100.mybicocca.data.calendar.bundle.AccountCalendars
import it.attendance100.mybicocca.data.mapper.calendar.toDomain
import it.attendance100.mybicocca.data.mapper.calendar.toEntity
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarFolder
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarSettings
import it.attendance100.mybicocca.domain.model.calendar.UserCalendar
import it.attendance100.mybicocca.domain.model.calendar.UserEventSeries
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import java.time.Instant
import java.time.LocalDate
import javax.inject.Inject

/** [UserCalendarStorage] on the app's Room database. */
class RoomUserCalendarStorage @Inject constructor(
    private val dao: UserCalendarDao,
) : UserCalendarStorage {

    override fun observeCalendars(accountId: AccountId): Flow<List<UserCalendar>> =
        dao.observeCalendars(accountId.value).map { rows -> rows.map { it.toDomain() } }

    override fun observeSettings(accountId: AccountId): Flow<List<CalendarSettings>> =
        dao.observeSettings(accountId.value).map { rows -> rows.map { it.toDomain() } }

    override fun observeFolders(accountId: AccountId): Flow<List<CalendarFolder>> =
        dao.observeFolders(accountId.value).map { rows -> rows.map { it.toDomain() } }

    override fun observeSeriesInRange(accountId: AccountId, start: LocalDate, end: LocalDate): Flow<List<UserEventSeries>> =
        dao.observeSeriesInRange(accountId.value, start.toString(), end.toString()).map { rows -> rows.map { it.toDomain() } }

    override suspend fun everything(accountId: AccountId) = AccountCalendars(
        folders = folders(accountId),
        calendars = calendars(accountId),
        settings = settings(accountId),
        events = dao.events(accountId.value).map { it.toDomain() },
    )

    override suspend fun calendars(accountId: AccountId) = dao.calendars(accountId.value).map { it.toDomain() }

    override suspend fun calendar(accountId: AccountId, id: CalendarId) = dao.calendar(accountId.value, id.value)?.toDomain()

    override suspend fun settings(accountId: AccountId) = dao.settings(accountId.value).map { it.toDomain() }

    override suspend fun folders(accountId: AccountId) = dao.folders(accountId.value).map { it.toDomain() }

    override suspend fun event(accountId: AccountId, id: String) = dao.event(accountId.value, id)?.toDomain()

    override suspend fun eventsOf(accountId: AccountId, calendarId: CalendarId) =
        dao.eventsOf(accountId.value, calendarId.value).map { it.toDomain() }

    override suspend fun overridesOf(accountId: AccountId, seriesId: String) =
        dao.overridesOf(accountId.value, seriesId).map { it.toDomain() }

    override suspend fun apply(accountId: AccountId, changes: StoredChanges) = dao.applyChanges(
        accountId = accountId.value,
        calendars = changes.calendars.map { it.toEntity() },
        folders = changes.folders.map { it.toEntity() },
        settings = changes.settings.map { it.toEntity() },
        events = changes.events.map { it.toEntity() },
        droppedSettings = changes.droppedSettings.map { it.value },
    )

    override suspend fun softDeleteCalendar(accountId: AccountId, calendarId: CalendarId, now: Instant) =
        dao.softDeleteCalendar(accountId.value, calendarId.value, now.toEpochMilli())

    override suspend fun deleteFolder(accountId: AccountId, folderId: String, now: Instant) =
        dao.deleteFolder(accountId.value, folderId, now.toEpochMilli())

    override suspend fun purgeTombstones(before: Instant) = dao.purgeTombstones(before.toEpochMilli())
}
