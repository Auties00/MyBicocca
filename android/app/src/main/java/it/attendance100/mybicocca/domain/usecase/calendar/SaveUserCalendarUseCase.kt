package it.attendance100.mybicocca.domain.usecase.calendar

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.UserCalendar
import it.attendance100.mybicocca.domain.repository.UserCalendarRepository
import javax.inject.Inject

/** Creates a personal calendar, or renames one. */
class SaveUserCalendarUseCase @Inject constructor(
    private val repository: UserCalendarRepository,
) {
    /** A new empty calendar, shown and listed after the others. */
    suspend operator fun invoke(
        accountId: AccountId,
        name: String,
        colorKey: CalendarColorKey?,
        folderId: String? = null,
    ): UserCalendar = repository.createCalendar(accountId, name, colorKey, folderId)

    suspend fun rename(accountId: AccountId, calendarId: CalendarId, name: String, description: String? = null) =
        repository.updateCalendar(accountId, calendarId, name, description)
}
