package it.attendance100.mybicocca.domain.repository

import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarElearningException
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendar
import kotlinx.coroutines.flow.Flow
import java.time.LocalDate
import java.time.YearMonth

/**
 * The calendar of an account over every folder it has: each career's lessons, bookings and
 * deadlines, the account's appointments and library seats, and the lessons and public exam dates
 * of the folders the student added. Events come with the folder they belong to and hidden ones are
 * included; which show is up to the student's settings.
 *
 * The `observe*` methods are hot, Room-backed flows: they emit on local writes and never touch the
 * network. Lessons and exams are read from the calendar's cache, kept per folder; the other
 * sources are merged in from the stores their features keep. The `refresh*` methods hit the
 * network, write through to Room and throw on failure.
 */
interface CalendarRepository {
    /** Events of [yearMonth], sorted by date and start time. */
    fun observeMonth(accountId: AccountId, yearMonth: YearMonth): Flow<Loadable<List<CalendarEvent>>>

    /** Events of a single [date], sorted by start time. */
    fun observeDay(accountId: AccountId, date: LocalDate): Flow<Loadable<List<CalendarEvent>>>

    /** The next [limit] events on or after [from]. */
    fun observeUpcoming(accountId: AccountId, from: LocalDate, limit: Int): Flow<Loadable<List<CalendarEvent>>>

    /** Whether any deadline of the account belongs to no career, which "Altre scadenze" then lists. */
    fun observeHasOtherDeadlines(accountId: AccountId): Flow<Boolean>

    /**
     * True once the month completed at least one sync, however stale now: an unhydrated month
     * shows a loading state instead of an empty grid.
     */
    fun observeMonthHydrated(accountId: AccountId, yearMonth: YearMonth): Flow<Boolean>

    /** True when every source of [scopes] covering the month is within its TTL. */
    suspend fun isMonthFresh(accountId: AccountId, yearMonth: YearMonth, scopes: Collection<CalendarScope>): Boolean

    /**
     * Syncs the sources of [scopes] covering [yearMonth]: a month of lessons, and the sources read
     * whole (bookings, exam dates, appointments, library seats). Per-source TTLs make the call cheap
     * when data is fresh unless [force] bypasses them. Throws when a source fails, appointments and
     * library seats aside, which are best-effort; when only e-learning failed, it throws a
     * [CalendarElearningException] after everything else synced.
     */
    suspend fun refreshMonth(accountId: AccountId, yearMonth: YearMonth, scopes: Collection<CalendarScope>, force: Boolean = false)

    /** Fire-and-forget refresh of the months beside [yearMonth]. Failures are silent. */
    suspend fun prefetchAdjacent(accountId: AccountId, yearMonth: YearMonth, scopes: Collection<CalendarScope>)

    /**
     * The lessons [calendar] would show from [from] to [to], read now and kept nowhere: what an
     * import preview compares with the student's week. Throws when they cannot be read.
     */
    suspend fun previewLessons(calendar: ExternalCalendar, from: LocalDate, to: LocalDate): List<CalendarEvent.Lesson>
}
