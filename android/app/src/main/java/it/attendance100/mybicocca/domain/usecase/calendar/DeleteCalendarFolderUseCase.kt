package it.attendance100.mybicocca.domain.usecase.calendar

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.repository.UserCalendarRepository
import javax.inject.Inject

/** Deletes a folder. Its calendars are kept and go back to the default sections. */
class DeleteCalendarFolderUseCase @Inject constructor(
    private val repository: UserCalendarRepository,
) {
    suspend operator fun invoke(accountId: AccountId, folderId: String) =
        repository.deleteFolder(accountId, folderId)
}
