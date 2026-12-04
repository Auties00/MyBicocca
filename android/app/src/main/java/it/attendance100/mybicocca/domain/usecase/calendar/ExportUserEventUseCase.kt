package it.attendance100.mybicocca.domain.usecase.calendar

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.ExportedFile
import it.attendance100.mybicocca.domain.repository.UserCalendarRepository
import javax.inject.Inject

/** A personal event as an iCalendar file, its whole series with it, for another calendar app. */
class ExportUserEventUseCase @Inject constructor(
    private val repository: UserCalendarRepository,
) {
    suspend operator fun invoke(accountId: AccountId, id: String): ExportedFile = repository.exportEvent(accountId, id)
}
