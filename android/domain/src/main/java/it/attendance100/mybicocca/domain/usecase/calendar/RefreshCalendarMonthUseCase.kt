package it.attendance100.mybicocca.domain.usecase.calendar

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.repository.CalendarRepository
import java.time.YearMonth
import javax.inject.Inject

/**
 * Syncs the sources of the given folders covering a month and persists the results. The calendar
 * tab runs it TTL-gated when the user lands on a month, and with [invoke]'s force flag from
 * pull-to-refresh; it throws when a required source fails so the screen can surface the failure
 * as a sync status.
 */
class RefreshCalendarMonthUseCase @Inject constructor(
    private val repository: CalendarRepository,
) {
    suspend operator fun invoke(
        accountId: AccountId,
        yearMonth: YearMonth,
        scopes: Collection<CalendarScope>,
        force: Boolean = false,
    ) = repository.refreshMonth(accountId, yearMonth, scopes, force)
}
