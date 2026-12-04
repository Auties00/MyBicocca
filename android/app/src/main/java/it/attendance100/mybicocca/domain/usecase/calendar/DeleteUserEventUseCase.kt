package it.attendance100.mybicocca.domain.usecase.calendar

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.SeriesScope
import it.attendance100.mybicocca.domain.repository.UserCalendarRepository
import javax.inject.Inject

/**
 * Deletes a personal event. On a repeating event [SeriesScope.Only] removes one occurrence ("Solo
 * questo") and [SeriesScope.All] the whole series ("Tutta la serie").
 */
class DeleteUserEventUseCase @Inject constructor(
    private val repository: UserCalendarRepository,
) {
    suspend operator fun invoke(accountId: AccountId, id: String, scope: SeriesScope = SeriesScope.All) =
        repository.deleteSeries(accountId, id, scope)
}
