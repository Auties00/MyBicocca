package it.attendance100.mybicocca.domain.usecase.calendar

import it.attendance100.mybicocca.domain.model.calendar.CalendarTree
import it.attendance100.mybicocca.domain.repository.AccountRepository
import it.attendance100.mybicocca.domain.repository.CalendarFolderRepository
import it.attendance100.mybicocca.domain.repository.CalendarRepository
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flowOf
import javax.inject.Inject

/**
 * Streams the calendar's folders for the active account: its own with a folder per career, then
 * the ones the student added, each source with its settings. Empty with no account.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class ObserveCalendarTreeUseCase @Inject constructor(
    private val accounts: AccountRepository,
    private val folders: CalendarFolderRepository,
    private val calendar: CalendarRepository,
) {
    operator fun invoke(): Flow<CalendarTree> =
        accounts.observeActiveAccount()
            .distinctUntilChanged { a, b -> a?.id == b?.id && a?.academic?.careers == b?.academic?.careers && a?.displayName == b?.displayName }
            .flatMapLatest { account ->
                if (account == null) {
                    flowOf(CalendarTree.Empty)
                } else {
                    combine(
                        folders.observeFolders(account.id),
                        folders.observeSettings(account.id),
                        calendar.observeHasOtherDeadlines(account.id),
                    ) { added, settings, otherDeadlines ->
                        CalendarTree.build(account.displayName, account.academic.careers, added, settings, otherDeadlines)
                    }
                }
            }
}
