package it.attendance100.mybicocca.domain.usecase.calendar

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.repository.CalendarRepository
import java.time.YearMonth
import javax.inject.Inject

/**
 * Tells whether every source of the shown folders covering a month is still within its TTL. The
 * calendar tab checks it before refreshing so switching to an already-fresh month does not flash
 * the sync indicator.
 */
class IsCalendarMonthFreshUseCase @Inject constructor(
    private val repository: CalendarRepository,
) {
    suspend operator fun invoke(accountId: AccountId, yearMonth: YearMonth, scopes: Collection<CalendarScope>): Boolean =
        repository.isMonthFresh(accountId, yearMonth, scopes)
}
