package it.attendance100.mybicocca.domain.usecase.calendar

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.UserEventSeries
import it.attendance100.mybicocca.domain.repository.UserCalendarRepository
import javax.inject.Inject

/** Loads a personal event as the editor shows it: a series, a one-off or a changed occurrence. */
class GetUserEventUseCase @Inject constructor(
    private val repository: UserCalendarRepository,
) {
    /** Null when the event does not exist or was deleted. */
    suspend operator fun invoke(accountId: AccountId, id: String): UserEventSeries? = repository.series(accountId, id)
}
