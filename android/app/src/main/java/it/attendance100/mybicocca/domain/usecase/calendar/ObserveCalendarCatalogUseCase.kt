package it.attendance100.mybicocca.domain.usecase.calendar

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarCatalog
import it.attendance100.mybicocca.domain.repository.UserCalendarRepository
import kotlinx.coroutines.flow.Flow
import javax.inject.Inject

/**
 * Streams the account's calendars, university and personal, with their colours, visibility and
 * folders: what the Calendari sheet lists and what the calendar filters its events by.
 */
class ObserveCalendarCatalogUseCase @Inject constructor(
    private val repository: UserCalendarRepository,
) {
    operator fun invoke(accountId: AccountId): Flow<CalendarCatalog> = repository.observeCatalog(accountId)
}
