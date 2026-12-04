package it.attendance100.mybicocca.demo.repository

import it.attendance100.mybicocca.data.calendar.RecurrenceExpander
import it.attendance100.mybicocca.data.calendar.RecurrenceFrequency
import it.attendance100.mybicocca.data.calendar.RecurrenceRule
import it.attendance100.mybicocca.data.calendar.StoredChanges
import it.attendance100.mybicocca.data.calendar.UserCalendarStorage
import it.attendance100.mybicocca.data.calendar.bundle.AccountCalendars
import it.attendance100.mybicocca.data.repository.UserCalendarRepositoryImpl
import it.attendance100.mybicocca.demo.DemoClock
import it.attendance100.mybicocca.demo.DemoCourses
import it.attendance100.mybicocca.demo.DemoStudent
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarFolder
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarKind
import it.attendance100.mybicocca.domain.model.calendar.CalendarSettings
import it.attendance100.mybicocca.domain.model.calendar.CourseLink
import it.attendance100.mybicocca.domain.model.calendar.UserCalendar
import it.attendance100.mybicocca.domain.model.calendar.UserEventSeries
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import javax.inject.Inject
import javax.inject.Singleton

/**
 * The live repository over memory: the demo build has no account rows in Room for the tables to
 * point at. It starts with a study calendar, a gym calendar filed in a folder, and their events
 * around [DemoClock.now]; edits, imports and exports work as on a real build until the app closes.
 */
@Singleton
class DemoUserCalendarRepository @Inject constructor() :
    UserCalendarRepositoryImpl(MemoryUserCalendarStorage(mapOf(DemoStudent.accountId to DemoUserCalendars.seed())))

/** The demo student's calendars when the app starts. */
internal object DemoUserCalendars {

    // Fixed ids keep the demo's screenshots and deep links the same on every run.
    val study = CalendarId("4f1c2a9e-5d1b-4c8e-9a51-2b7d0c3e6f10")
    val gym = CalendarId("8a2d4b6c-1e3f-4a5b-8c7d-9e0f1a2b3c4d")
    const val PERSONAL_FOLDER = "c3e5a7b9-2d4f-4e6a-8b0c-1d2e3f4a5b6c"
    const val STUDY_SERIES = "0b9e8d7c-6a5f-4e3d-9c2b-1a0f9e8d7c6b"
    const val GYM_SERIES = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f"
    const val ESSAY = "2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a"

    fun seed(): AccountCalendars {
        val account = DemoStudent.accountId
        val today = DemoClock.now.toLocalDate()
        val created = DemoClock.instant(DemoClock.now.minusWeeks(3))
        fun calendar(id: CalendarId, name: String) = UserCalendar(
            accountId = account,
            id = id,
            kind = CalendarKind.LOCAL,
            name = name,
            description = null,
            ownerId = null,
            origin = null,
            createdAt = created,
            updatedAt = created,
            deletedAt = null,
        )
        fun timed(
            id: String,
            calendarId: CalendarId,
            title: String,
            start: LocalDate,
            from: LocalTime,
            to: LocalTime,
            rule: RecurrenceRule,
            course: CourseLink? = null,
            location: String? = null,
        ) = UserEventSeries(
            accountId = account,
            id = id,
            calendarId = calendarId,
            uid = UserEventSeries.uidFor(id),
            title = title,
            location = location,
            course = course,
            startDate = start,
            endDate = start,
            allDay = false,
            startTime = from,
            endTime = to,
            rrule = rule.format(),
            lastDate = RecurrenceExpander.lastDate(start, start, rule),
            createdAt = created,
            updatedAt = created,
        )
        return AccountCalendars(
            folders = listOf(
                CalendarFolder(
                    accountId = account,
                    id = PERSONAL_FOLDER,
                    name = "Personale",
                    sortOrder = 0,
                    collapsed = false,
                    createdAt = created,
                    updatedAt = created,
                    deletedAt = null,
                ),
            ),
            calendars = listOf(calendar(study, "Studio"), calendar(gym, "Palestra")),
            settings = listOf(
                // No colour: each study session takes the colour of its course.
                CalendarSettings(account, study, colorKey = null, sortOrder = 0, updatedAt = created),
                CalendarSettings(account, gym, CalendarColorKey.GREEN, folderId = PERSONAL_FOLDER, sortOrder = 1, updatedAt = created),
            ),
            events = listOf(
                timed(
                    id = STUDY_SERIES,
                    calendarId = study,
                    title = "Studio Algoritmi",
                    start = today.minusWeeks(2).with(DayOfWeek.TUESDAY),
                    from = LocalTime.of(17, 0),
                    to = LocalTime.of(19, 0),
                    // Up to the day before the algorithms exam.
                    rule = RecurrenceRule(
                        RecurrenceFrequency.WEEKLY,
                        byDay = setOf(DayOfWeek.TUESDAY, DayOfWeek.THURSDAY),
                        until = today.plusDays(12),
                    ),
                    course = CourseLink(DemoCourses.algorithms.code, DemoCourses.algorithms.name),
                    location = "Biblioteca Centrale",
                ),
                timed(
                    id = GYM_SERIES,
                    calendarId = gym,
                    title = "Palestra",
                    start = today.minusWeeks(3).with(DayOfWeek.MONDAY),
                    from = LocalTime.of(19, 0),
                    to = LocalTime.of(20, 30),
                    rule = RecurrenceRule(RecurrenceFrequency.WEEKLY, byDay = setOf(DayOfWeek.MONDAY, DayOfWeek.WEDNESDAY, DayOfWeek.FRIDAY)),
                ),
                UserEventSeries(
                    accountId = account,
                    id = ESSAY,
                    calendarId = study,
                    uid = UserEventSeries.uidFor(ESSAY),
                    title = "Consegna tesina",
                    startDate = today.plusDays(4),
                    endDate = today.plusDays(4),
                    allDay = true,
                    startTime = null,
                    endTime = null,
                    createdAt = created,
                    updatedAt = created,
                ),
            ),
        )
    }
}

/** [UserCalendarStorage] kept in memory, with the same rules as the Room tables. */
internal class MemoryUserCalendarStorage(seed: Map<AccountId, AccountCalendars>) : UserCalendarStorage {

    private val state = MutableStateFlow(seed)

    private fun of(accountId: AccountId) = state.value[accountId] ?: AccountCalendars()

    private fun observe(accountId: AccountId): Flow<AccountCalendars> =
        state.map { it[accountId] ?: AccountCalendars() }.distinctUntilChanged()

    private fun edit(accountId: AccountId, change: (AccountCalendars) -> AccountCalendars) =
        state.update { all -> all + (accountId to change(all[accountId] ?: AccountCalendars())) }

    override fun observeCalendars(accountId: AccountId) = observe(accountId).map { data -> data.calendars.filter { it.deletedAt == null } }

    override fun observeSettings(accountId: AccountId) = observe(accountId).map { it.settings }

    override fun observeFolders(accountId: AccountId) = observe(accountId).map { data -> data.folders.filter { it.deletedAt == null } }

    override fun observeSeriesInRange(accountId: AccountId, start: LocalDate, end: LocalDate) = observe(accountId).map { data ->
        val live = data.calendars.filter { it.deletedAt == null }.mapTo(mutableSetOf()) { it.id }
        UserCalendarStorage.seriesInRange(data.events, live, start, end)
    }

    override suspend fun everything(accountId: AccountId) = of(accountId)

    override suspend fun calendars(accountId: AccountId) = of(accountId).calendars

    override suspend fun calendar(accountId: AccountId, id: CalendarId) = of(accountId).calendars.firstOrNull { it.id == id }

    override suspend fun settings(accountId: AccountId) = of(accountId).settings

    override suspend fun folders(accountId: AccountId) = of(accountId).folders

    override suspend fun event(accountId: AccountId, id: String) = of(accountId).events.firstOrNull { it.id == id }

    override suspend fun eventsOf(accountId: AccountId, calendarId: CalendarId) =
        of(accountId).events.filter { it.calendarId == calendarId }

    override suspend fun overridesOf(accountId: AccountId, seriesId: String) =
        of(accountId).events.filter { it.seriesId == seriesId && it.recurrenceDate != null }

    override suspend fun apply(accountId: AccountId, changes: StoredChanges) {
        val current = of(accountId)
        val events = replace(current.events, changes.events) { it.id }
        val keys = events.groupingBy { Triple(it.calendarId, it.uid, it.recurrenceDate) }.eachCount()
        check(keys.values.all { it == 1 }) { "Two events share a uid and day in one calendar" }
        edit(accountId) { data ->
            data.copy(
                calendars = replace(data.calendars, changes.calendars) { it.id },
                folders = replace(data.folders, changes.folders) { it.id },
                settings = replace(data.settings, changes.settings) { it.calendarId }
                    .filter { it.calendarId !in changes.droppedSettings },
                events = events,
            )
        }
    }

    override suspend fun softDeleteCalendar(accountId: AccountId, calendarId: CalendarId, now: Instant) = edit(accountId) { data ->
        data.copy(
            calendars = data.calendars.map { if (it.id == calendarId && it.deletedAt == null) it.copy(deletedAt = now, updatedAt = later(it.updatedAt, now)) else it },
            events = data.events.map {
                if (it.calendarId == calendarId && it.deletedAt == null) it.copy(deletedAt = now, updatedAt = later(it.updatedAt, now)) else it
            },
            settings = data.settings.filter { it.calendarId != calendarId },
        )
    }

    override suspend fun deleteFolder(accountId: AccountId, folderId: String, now: Instant) = edit(accountId) { data ->
        data.copy(
            folders = data.folders.map { if (it.id == folderId && it.deletedAt == null) it.copy(deletedAt = now, updatedAt = later(it.updatedAt, now)) else it },
            settings = data.settings.map { if (it.folderId == folderId) it.copy(folderId = null, updatedAt = later(it.updatedAt, now)) else it },
        )
    }

    override suspend fun purgeTombstones(before: Instant) = state.update { all ->
        all.mapValues { (_, data) ->
            val calendars = data.calendars.filter { it.deletedAt == null || it.deletedAt >= before }
            val kept = calendars.mapTo(mutableSetOf()) { it.id }
            data.copy(
                calendars = calendars,
                folders = data.folders.filter { it.deletedAt == null || it.deletedAt >= before },
                events = data.events.filter { (it.deletedAt == null || it.deletedAt >= before) && it.calendarId in kept },
            )
        }
    }

    private fun later(previous: Instant, now: Instant) = if (now > previous) now else previous.plusMillis(1)

    private fun <T, K> replace(rows: List<T>, changed: List<T>, key: (T) -> K): List<T> {
        if (changed.isEmpty()) return rows
        val byKey = changed.associateBy(key)
        val kept = rows.filter { key(it) !in byKey }
        return kept + changed
    }
}
