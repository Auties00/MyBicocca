package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars

import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarFolderNode
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.CalendarTree
import it.attendance100.mybicocca.domain.model.calendar.FolderKind
import it.attendance100.mybicocca.domain.model.calendar.FolderVisibility
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ManageCalendarFoldersUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObserveCalendarTreeUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.UpdateCalendarSettingsUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.ObserveCourseSelectionUseCase
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * Backs Calendari: the account's folders with a folder per career, then the ones the student
 * added, each source shown or hidden, coloured and folded away from here, and the folders the
 * student added renamed or removed. [lessonCounts] says how many courses each career follows.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@HiltViewModel
class CalendarsViewModel @Inject constructor(
    observeActiveAccount: ObserveActiveAccountUseCase,
    observeCalendarTree: ObserveCalendarTreeUseCase,
    observeCourseSelection: ObserveCourseSelectionUseCase,
    private val updateSettings: UpdateCalendarSettingsUseCase,
    private val manageFolders: ManageCalendarFoldersUseCase,
) : ViewModel() {

    private val accountId: Flow<AccountId?> = observeActiveAccount().map { it?.id }.distinctUntilChanged()

    val tree: StateFlow<CalendarTree?> = observeCalendarTree()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), null)

    val lessonCounts: StateFlow<Map<CareerId, Int>> = observeActiveAccount()
        .map { account -> account?.let { it.id to it.academic.careers.map { career -> career.id } } }
        .distinctUntilChanged()
        .flatMapLatest { pair ->
            val (account, careers) = pair ?: return@flatMapLatest flowOf(emptyMap())
            if (careers.isEmpty()) flowOf(emptyMap())
            else combine(careers.map { career -> observeCourseSelection(account, career).map { career to (it?.courses?.size ?: -1) } }) {
                it.toMap().filterValues { count -> count >= 0 }
            }
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), emptyMap())

    fun setVisible(ids: Collection<CalendarId>, visible: Boolean) = launch("Showing sources") { account ->
        updateSettings.setVisible(account, ids, visible)
    }

    /** A folder's switch: shows every source of it unless all already show, then hides them all. */
    fun toggleFolder(node: CalendarFolderNode) {
        setVisible(node.layers.map { it.id }, node.visibility != FolderVisibility.ALL)
    }

    /** The account's switch: covers its careers, followed programmes, and own sources. */
    fun toggleAccount() {
        val current = tree.value ?: return
        val programmeLayers = current.folders
            .filter { it.folder.kind == FolderKind.PROGRAMME }
            .flatMap { it.layers }
        val all = current.account.allLayers + programmeLayers
        val allVisible = all.isEmpty() || all.all { it.visible }
        setVisible(all.map { it.id }, !allVisible)
    }

    fun setCollapsed(scope: CalendarScope, collapsed: Boolean) = launch("Folding a folder") { account ->
        updateSettings.setCollapsed(account, scope, collapsed)
    }

    fun setColor(id: CalendarId, colorKey: CalendarColorKey?) = launch("Colouring a source") { account ->
        updateSettings.setColor(account, id, colorKey)
    }

    fun renameFolder(folderId: String, name: String, label: String? = null) {
        val folder = tree.value?.folders?.firstOrNull { it.folder.id == folderId }?.folder ?: return
        val updatedLabel = if (folder.kind == FolderKind.IMPORTED) label else folder.label
        launch("Renaming a folder") { manageFolders.rename(folder, name, updatedLabel) }
    }

    fun deleteFolder(folderId: String, onDeleted: () -> Unit) = launch("Deleting a folder") { account ->
        manageFolders.delete(account, folderId)
        onDeleted()
    }

    private fun launch(what: String, block: suspend (AccountId) -> Unit) {
        viewModelScope.launch {
            val account = accountId.filterNotNull().first()
            runCatching { block(account) }.onFailure { Log.w(TAG, "$what failed", it) }
        }
    }

    private companion object {
        const val STATE_KEEP_ALIVE_MS = 5_000L
        const val TAG = "Calendars"
    }
}
