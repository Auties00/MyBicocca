package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars

import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarCatalog
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CatalogCalendar
import it.attendance100.mybicocca.domain.model.calendar.FolderVisibility
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.DeleteCalendarFolderUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.DeleteUserCalendarUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObserveCalendarCatalogUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.SaveCalendarFolderUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.SaveUserCalendarUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.UpdateCalendarSettingsUseCase
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * Backs the Calendari sheet: the account's calendars in their sections, the switches that show and
 * hide them, and the calendar and folder editors with their drafts.
 *
 * Switches apply at once. The editors keep a draft until it is saved, so leaving one with edits can
 * ask first, as "Gestisci corsi" does. Each draft belongs to the editor page that opened it
 * ([CalendarEditorState.session]): a confirmation page pushed above the editor and closed again
 * finds the draft as it was. Everything is local, so nothing waits for the network.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@HiltViewModel
class CalendarsViewModel @Inject constructor(
    observeActiveAccount: ObserveActiveAccountUseCase,
    observeCalendarCatalog: ObserveCalendarCatalogUseCase,
    private val updateSettings: UpdateCalendarSettingsUseCase,
    private val saveUserCalendar: SaveUserCalendarUseCase,
    private val deleteUserCalendar: DeleteUserCalendarUseCase,
    private val saveCalendarFolder: SaveCalendarFolderUseCase,
    private val deleteCalendarFolder: DeleteCalendarFolderUseCase,
) : ViewModel() {

    private val accountId: Flow<AccountId?> = observeActiveAccount()
        .map { it?.id }
        .distinctUntilChanged()

    /** The account's calendars and folders; null until they first load. */
    val catalog: StateFlow<CalendarCatalog?> = accountId
        .flatMapLatest { account ->
            if (account == null) flowOf(CalendarCatalog(emptyList(), emptyList()))
            else observeCalendarCatalog(account)
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), null)

    val sections: StateFlow<List<CalendarSection>?> = catalog
        .map { it?.let(::calendarSections) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), null)

    private val _calendarEditor = MutableStateFlow<CalendarEditorState?>(null)
    val calendarEditor: StateFlow<CalendarEditorState?> = _calendarEditor.asStateFlow()

    private val _folderEditor = MutableStateFlow<FolderEditorState?>(null)
    val folderEditor: StateFlow<FolderEditorState?> = _folderEditor.asStateFlow()

    private var calendarOpenJob: Job? = null
    private var folderOpenJob: Job? = null

    fun setVisible(calendarId: CalendarId, visible: Boolean) = write("show ${calendarId.value}") { account ->
        updateSettings.setVisible(account, listOf(calendarId), visible)
    }

    /** A folder's switch: shows every calendar in it unless all of them already show. */
    fun toggleFolder(folderId: String) = write("toggle folder $folderId") { account ->
        val catalog = loadedCatalog()
        val members = catalog.calendarsIn(folderId).map { it.id }
        if (members.isNotEmpty()) {
            updateSettings.setVisible(account, members, visible = catalog.visibility(folderId) != FolderVisibility.ALL)
        }
    }

    fun setCollapsed(folderId: String, collapsed: Boolean) = write("collapse folder $folderId") { account ->
        saveCalendarFolder.setCollapsed(account, folderId, collapsed)
    }

    /**
     * Opens the calendar editor for [session]: on [calendarId], or on a new calendar filed in
     * [folderId]. A new one starts with the colour the student's calendars use least. Opening the
     * session already open keeps its draft.
     */
    fun openCalendarEditor(session: String, calendarId: CalendarId?, folderId: String? = null) {
        if (_calendarEditor.value?.session == session) return
        calendarOpenJob?.cancel()
        _calendarEditor.value = null
        calendarOpenJob = viewModelScope.launch {
            val catalog = loadedCatalog()
            val entry = calendarId?.let { catalog[it] }
            // A calendar deleted meanwhile: the page closes itself.
            if (calendarId != null && entry == null) return@launch
            _calendarEditor.value = if (entry == null) {
                val draft = CalendarDraft(
                    name = "",
                    colorKey = CalendarColorKey.nextFree(catalog.calendars.filterIsInstance<CatalogCalendar.User>().map { it.colorKey }),
                    folderId = folderId?.takeIf { id -> catalog.folders.any { it.id == id } },
                )
                CalendarEditorState(session, null, nameEditable = true, recolorable = true, initial = draft, draft = draft)
            } else {
                val draft = CalendarDraft(
                    name = (entry as? CatalogCalendar.User)?.calendar?.name.orEmpty(),
                    colorKey = entry.colorKey,
                    folderId = entry.settings.folderId,
                )
                CalendarEditorState(
                    session = session,
                    calendarId = entry.id,
                    nameEditable = entry.isEditable,
                    recolorable = (entry as? CatalogCalendar.System)?.calendar?.recolorable ?: true,
                    initial = draft,
                    draft = draft,
                )
            }
        }
    }

    fun setCalendarName(name: String) = editCalendar { it.copy(name = name) }

    fun setCalendarColor(colorKey: CalendarColorKey?) = editCalendar { it.copy(colorKey = colorKey) }

    fun setCalendarFolder(folderId: String?) = editCalendar { it.copy(folderId = folderId) }

    private fun editCalendar(change: (CalendarDraft) -> CalendarDraft) {
        _calendarEditor.update { state ->
            state?.takeUnless { it.saving }?.let { it.copy(draft = change(it.draft), saveError = null) } ?: state
        }
    }

    /** Creates the calendar, or writes what changed in it, then calls [onSaved]. */
    fun saveCalendar(onSaved: () -> Unit) {
        val state = _calendarEditor.value?.takeIf { it.canSave } ?: return
        _calendarEditor.value = state.copy(saving = true, saveError = null)
        viewModelScope.launch {
            try {
                val account = accountId.filterNotNull().first()
                val draft = state.draft
                val id = state.calendarId
                if (id == null) {
                    saveUserCalendar(account, draft.name.trim(), draft.colorKey, draft.folderId)
                } else {
                    if (state.nameEditable && draft.name.trim() != state.initial.name.trim()) {
                        saveUserCalendar.rename(account, id, draft.name.trim())
                    }
                    if (state.recolorable && draft.colorKey != state.initial.colorKey) {
                        updateSettings.setColor(account, id, draft.colorKey)
                    }
                    if (draft.folderId != state.initial.folderId) {
                        updateSettings.setFolder(account, id, draft.folderId)
                    }
                }
                // Saved: the draft is what is stored now, so closing does not ask.
                _calendarEditor.update { current ->
                    if (current?.session == state.session) current.copy(initial = current.draft, saving = false) else current
                }
                onSaved()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                Log.w(TAG, "Saving calendar ${state.calendarId?.value} failed", e)
                _calendarEditor.update { current ->
                    if (current?.session == state.session) current.copy(saving = false, saveError = e) else current
                }
            }
        }
    }

    /** Opens the folder editor for [session] on [folderId], or on a new folder; see [openCalendarEditor]. */
    fun openFolderEditor(session: String, folderId: String?) {
        if (_folderEditor.value?.session == session) return
        folderOpenJob?.cancel()
        _folderEditor.value = null
        folderOpenJob = viewModelScope.launch {
            val catalog = loadedCatalog()
            val folder = folderId?.let { id -> catalog.folders.firstOrNull { it.id == id } }
            if (folderId != null && folder == null) return@launch
            val draft = FolderDraft(
                name = folder?.name.orEmpty(),
                members = folder?.let { catalog.calendarsIn(it.id).map(CatalogCalendar::id) }.orEmpty(),
            )
            _folderEditor.value = FolderEditorState(session, folder?.id, initial = draft, draft = draft)
        }
    }

    fun setFolderName(name: String) = editFolder { it.copy(name = name) }

    /** Puts [calendarId] in the folder, or takes it out. */
    fun toggleMember(calendarId: CalendarId) = editFolder { draft ->
        draft.copy(members = if (calendarId in draft.members) draft.members - calendarId else draft.members + calendarId)
    }

    private fun editFolder(change: (FolderDraft) -> FolderDraft) {
        _folderEditor.update { state ->
            state?.takeUnless { it.saving }?.let { it.copy(draft = change(it.draft), saveError = null) } ?: state
        }
    }

    /**
     * Creates the folder, or renames it, then files the calendars: one added leaves the folder it
     * was in, one taken out goes to none. Calls [onSaved] once written.
     */
    fun saveFolder(onSaved: () -> Unit) {
        val state = _folderEditor.value?.takeIf { it.canSave } ?: return
        _folderEditor.value = state.copy(saving = true, saveError = null)
        viewModelScope.launch {
            var created: String? = null
            try {
                val account = accountId.filterNotNull().first()
                val draft = state.draft
                val id = state.folderId ?: saveCalendarFolder(account, draft.name.trim()).id
                if (state.folderId == null) created = id
                if (state.folderId != null && draft.name.trim() != state.initial.name.trim()) {
                    saveCalendarFolder.rename(account, id, draft.name.trim())
                }
                draft.members.filterNot { it in state.initial.members }.forEach { updateSettings.setFolder(account, it, id) }
                state.initial.members.filterNot { it in draft.members }.forEach { updateSettings.setFolder(account, it, null) }
                _folderEditor.update { current ->
                    if (current?.session == state.session) current.copy(initial = current.draft, saving = false) else current
                }
                onSaved()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                val createdId = created
                Log.w(TAG, "Saving folder ${state.folderId ?: createdId} failed", e)
                _folderEditor.update { current ->
                    if (current == null || current.session != state.session) {
                        current
                    } else if (createdId != null) {
                        // The folder exists now: a retry files the calendars into it instead of creating another.
                        current.copy(
                            folderId = createdId,
                            initial = FolderDraft(state.draft.name, emptyList()),
                            saving = false,
                            saveError = e,
                        )
                    } else {
                        current.copy(saving = false, saveError = e)
                    }
                }
            }
        }
    }

    /** How many events [calendarId] holds, for the delete confirmation; null when it cannot be read. */
    suspend fun eventCount(calendarId: CalendarId): Int? = try {
        deleteUserCalendar.eventCount(accountId.filterNotNull().first(), calendarId)
    } catch (e: CancellationException) {
        throw e
    } catch (e: Throwable) {
        Log.w(TAG, "Counting the events of ${calendarId.value} failed", e)
        null
    }

    /** Deletes a calendar of the student's with its events, then calls [onDeleted]. */
    fun deleteCalendar(calendarId: CalendarId, onDeleted: () -> Unit) = write("delete ${calendarId.value}") { account ->
        deleteUserCalendar(account, calendarId)
        onDeleted()
    }

    /** Deletes a folder, leaving its calendars in none, then calls [onDeleted]. */
    fun deleteFolder(folderId: String, onDeleted: () -> Unit) = write("delete folder $folderId") { account ->
        deleteCalendarFolder(account, folderId)
        onDeleted()
    }

    private suspend fun loadedCatalog(): CalendarCatalog = catalog.filterNotNull().first()

    /** Runs a write for the active account. They are local, so a failure is only logged. */
    private fun write(what: String, block: suspend (AccountId) -> Unit) {
        viewModelScope.launch {
            try {
                block(accountId.filterNotNull().first())
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                Log.w(TAG, "Calendars: $what failed", e)
            }
        }
    }

    private companion object {
        const val STATE_KEEP_ALIVE_MS = 5_000L
        const val TAG = "Calendars"
    }
}
