package it.attendance100.mybicocca.data.calendar

import it.attendance100.mybicocca.data.calendar.bundle.AccountCalendars
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarFolder
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarSettings
import it.attendance100.mybicocca.domain.model.calendar.UserCalendar
import it.attendance100.mybicocca.domain.model.calendar.UserEventSeries
import kotlinx.coroutines.flow.Flow
import java.time.Instant
import java.time.LocalDate

/**
 * Rows to write together, each replacing the stored row with the same id.
 *
 * @property droppedSettings Calendars whose settings row is removed, so they go back to the defaults.
 */
data class StoredChanges(
    val calendars: List<UserCalendar> = emptyList(),
    val folders: List<CalendarFolder> = emptyList(),
    val settings: List<CalendarSettings> = emptyList(),
    val events: List<UserEventSeries> = emptyList(),
    val droppedSettings: List<CalendarId> = emptyList(),
)

/**
 * Where the student's calendars are kept: Room on a real build, memory in the demo. Reads return
 * deleted rows unless they say otherwise; the repository decides what counts. Every write is one
 * transaction.
 */
interface UserCalendarStorage {

    /** Live calendars only. */
    fun observeCalendars(accountId: AccountId): Flow<List<UserCalendar>>

    fun observeSettings(accountId: AccountId): Flow<List<CalendarSettings>>

    /** Live folders only. */
    fun observeFolders(accountId: AccountId): Flow<List<CalendarFolder>>

    /** See [seriesInRange]. */
    fun observeSeriesInRange(accountId: AccountId, start: LocalDate, end: LocalDate): Flow<List<UserEventSeries>>

    suspend fun everything(accountId: AccountId): AccountCalendars

    suspend fun calendars(accountId: AccountId): List<UserCalendar>

    suspend fun calendar(accountId: AccountId, id: CalendarId): UserCalendar?

    suspend fun settings(accountId: AccountId): List<CalendarSettings>

    suspend fun folders(accountId: AccountId): List<CalendarFolder>

    suspend fun event(accountId: AccountId, id: String): UserEventSeries?

    suspend fun eventsOf(accountId: AccountId, calendarId: CalendarId): List<UserEventSeries>

    /** The changed occurrences of the series [seriesId]. */
    suspend fun overridesOf(accountId: AccountId, seriesId: String): List<UserEventSeries>

    /** Writes [changes]; a new event with the uid and day of another in its calendar fails the write. */
    suspend fun apply(accountId: AccountId, changes: StoredChanges)

    /** Deletes the calendar and its events, and drops its settings. */
    suspend fun softDeleteCalendar(accountId: AccountId, calendarId: CalendarId, now: Instant)

    /** Deletes the folder and takes its calendars out of it. */
    suspend fun deleteFolder(accountId: AccountId, folderId: String, now: Instant)

    /** Drops the rows of every account deleted before [before]. */
    suspend fun purgeTombstones(before: Instant)

    companion object {
        /**
         * The rows of [events] the range query returns: live events of [liveCalendars] that can
         * have an occurrence in [start]..[end], plus every changed occurrence of a series it
         * returns. The Room query does the same in SQL.
         */
        fun seriesInRange(
            events: List<UserEventSeries>,
            liveCalendars: Set<CalendarId>,
            start: LocalDate,
            end: LocalDate,
        ): List<UserEventSeries> {
            val live = events.filter { it.deletedAt == null && it.calendarId in liveCalendars }
            fun inRange(row: UserEventSeries): Boolean {
                val last = if (row.rrule == null) row.endDate else row.lastDate ?: LocalDate.MAX
                return row.startDate <= end && last >= start
            }
            val series = live.filter { it.rrule != null && inRange(it) }.mapTo(mutableSetOf()) { it.id }
            return live
                .filter { inRange(it) || (it.recurrenceDate != null && it.seriesId in series) }
                .sortedWith(compareBy({ it.startDate }, { it.startTime }))
        }
    }
}
