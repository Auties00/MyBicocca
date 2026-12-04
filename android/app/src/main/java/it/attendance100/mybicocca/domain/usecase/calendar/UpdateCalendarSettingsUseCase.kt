package it.attendance100.mybicocca.domain.usecase.calendar

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.repository.UserCalendarRepository
import javax.inject.Inject

/**
 * Changes how calendars look to the student, university ones included: shown or hidden, colour,
 * folder and order. Hiding a calendar only filters the view; its events are still kept up to date.
 */
class UpdateCalendarSettingsUseCase @Inject constructor(
    private val repository: UserCalendarRepository,
) {
    /** Shows or hides [calendarIds]; a folder's switch passes all of its calendars. */
    suspend fun setVisible(accountId: AccountId, calendarIds: Collection<CalendarId>, visible: Boolean) =
        repository.setVisible(accountId, calendarIds, visible)

    /** Null goes back to the default colour. Exams keep theirs. */
    suspend fun setColor(accountId: AccountId, calendarId: CalendarId, colorKey: CalendarColorKey?) =
        repository.setColor(accountId, calendarId, colorKey)

    /** Null takes the calendar out of its folder. */
    suspend fun setFolder(accountId: AccountId, calendarId: CalendarId, folderId: String?) =
        repository.setFolder(accountId, calendarId, folderId)

    suspend fun reorder(accountId: AccountId, ordered: List<CalendarId>) =
        repository.reorderCalendars(accountId, ordered)
}
