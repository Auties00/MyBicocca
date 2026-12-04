package it.attendance100.mybicocca.domain.usecase.calendar

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.repository.UserCalendarRepository
import javax.inject.Inject

/** Deletes a personal calendar with every event in it. University calendars cannot be deleted. */
class DeleteUserCalendarUseCase @Inject constructor(
    private val repository: UserCalendarRepository,
) {
    suspend operator fun invoke(accountId: AccountId, calendarId: CalendarId) =
        repository.deleteCalendar(accountId, calendarId)

    /** How many events go with it, for the confirmation. */
    suspend fun eventCount(accountId: AccountId, calendarId: CalendarId): Int =
        repository.eventCount(accountId, calendarId)
}
