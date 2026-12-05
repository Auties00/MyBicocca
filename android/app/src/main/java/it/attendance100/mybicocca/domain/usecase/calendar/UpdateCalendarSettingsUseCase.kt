package it.attendance100.mybicocca.domain.usecase.calendar

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.repository.CalendarFolderRepository
import javax.inject.Inject

/**
 * Changes how the calendar's folders and sources look to the student: shown or hidden, colour,
 * folded away. Hiding a source only filters the view; its events are still kept up to date.
 */
class UpdateCalendarSettingsUseCase @Inject constructor(
    private val repository: CalendarFolderRepository,
) {
    /** Shows or hides [calendarIds]; a folder's switch passes all of its sources. */
    suspend fun setVisible(accountId: AccountId, calendarIds: Collection<CalendarId>, visible: Boolean) =
        repository.setVisible(accountId, calendarIds, visible)

    /** Null goes back to the default colour. Exams keep theirs. */
    suspend fun setColor(accountId: AccountId, calendarId: CalendarId, colorKey: CalendarColorKey?) =
        repository.setColor(accountId, calendarId, colorKey)

    suspend fun setCollapsed(accountId: AccountId, scope: CalendarScope, collapsed: Boolean) =
        repository.setCollapsed(accountId, scope, collapsed)
}
