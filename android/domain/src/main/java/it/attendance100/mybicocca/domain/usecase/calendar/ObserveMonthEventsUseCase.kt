package it.attendance100.mybicocca.domain.usecase.calendar

import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.repository.CalendarRepository
import kotlinx.coroutines.flow.Flow
import java.time.YearMonth
import javax.inject.Inject

/**
 * Streams one month of the events of every folder from the local cache. Backs the calendar tab's
 * month grid and agenda; the screen also collects the adjacent months through it so swiping
 * between months never starts from an empty grid.
 */
class ObserveMonthEventsUseCase @Inject constructor(
    private val repository: CalendarRepository,
) {
    operator fun invoke(accountId: AccountId, yearMonth: YearMonth): Flow<Loadable<List<CalendarEvent>>> =
        repository.observeMonth(accountId, yearMonth)
}
