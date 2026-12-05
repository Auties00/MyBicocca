package it.attendance100.mybicocca.domain.repository

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarFolder
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.CalendarSettings
import kotlinx.coroutines.flow.Flow

/**
 * The folders the student added beside their account's, and what they changed about each folder
 * and source: which show, in which colour, which are folded away. Kept on the device per account
 * and wiped with it.
 */
interface CalendarFolderRepository {
    fun observeFolders(accountId: AccountId): Flow<List<CalendarFolder>>

    fun observeSettings(accountId: AccountId): Flow<List<CalendarSettings>>

    /**
     * Adds [folder], or replaces the one with its id. With [resync] its lessons and exam dates are
     * read again at once, as after a change of courses.
     */
    suspend fun saveFolder(folder: CalendarFolder, resync: Boolean = true)

    /** Removes the folder and what was set about it. */
    suspend fun deleteFolder(accountId: AccountId, folderId: String)

    suspend fun setVisible(accountId: AccountId, ids: Collection<CalendarId>, visible: Boolean)

    /** Gives [id] the colour [colorKey]; null brings back its default. */
    suspend fun setColor(accountId: AccountId, id: CalendarId, colorKey: CalendarColorKey?)

    suspend fun setCollapsed(accountId: AccountId, scope: CalendarScope, collapsed: Boolean)
}
