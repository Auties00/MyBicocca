package it.attendance100.mybicocca.domain.repository

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.CalendarSettings
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendar
import kotlinx.coroutines.flow.Flow

/**
 * The external calendars the student added beside their account's, and what they changed about
 * each calendar group and source: which show, in which colour, which are folded away. Kept on the
 * device per account and wiped with it.
 */
interface ExternalCalendarRepository {
    fun observeCalendars(accountId: AccountId): Flow<List<ExternalCalendar>>

    fun observeSettings(accountId: AccountId): Flow<List<CalendarSettings>>

    /**
     * Adds [calendar], or replaces the one with its id. With [resync] its lessons and exam dates
     * are read again at once, as after a change of courses.
     */
    suspend fun saveCalendar(calendar: ExternalCalendar, resync: Boolean = true)

    /** Removes the external calendar and what was set about it. */
    suspend fun deleteCalendar(accountId: AccountId, calendarId: String)

    suspend fun setVisible(accountId: AccountId, ids: Collection<CalendarId>, visible: Boolean)

    /** Gives [id] the colour [colorKey]; null brings back its default. */
    suspend fun setColor(accountId: AccountId, id: CalendarId, colorKey: CalendarColorKey?)

    suspend fun setCollapsed(accountId: AccountId, scope: CalendarScope, collapsed: Boolean)
}
