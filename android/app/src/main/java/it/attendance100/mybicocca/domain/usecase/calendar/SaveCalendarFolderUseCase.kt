package it.attendance100.mybicocca.domain.usecase.calendar

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarFolder
import it.attendance100.mybicocca.domain.repository.UserCalendarRepository
import javax.inject.Inject

/** Creates, renames, collapses and orders the folders ("cartelle") calendars are filed in. */
class SaveCalendarFolderUseCase @Inject constructor(
    private val repository: UserCalendarRepository,
) {
    /** A new empty folder, listed after the others. */
    suspend operator fun invoke(accountId: AccountId, name: String): CalendarFolder =
        repository.createFolder(accountId, name)

    suspend fun rename(accountId: AccountId, folderId: String, name: String) =
        repository.renameFolder(accountId, folderId, name)

    suspend fun setCollapsed(accountId: AccountId, folderId: String, collapsed: Boolean) =
        repository.setFolderCollapsed(accountId, folderId, collapsed)

    suspend fun reorder(accountId: AccountId, ordered: List<String>) =
        repository.reorderFolders(accountId, ordered)
}
