package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars

import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarGroupNode
import it.attendance100.mybicocca.domain.model.calendar.CalendarGroupVisibility
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.CalendarTree
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarKind
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ManageExternalCalendarsUseCase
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
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.calendarId
import it.attendance100.mybicocca.domain.repository.CalendarRepository
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import java.time.LocalDate

/**
 * Backs Calendari: the account's calendars with a group per career, then the external calendars
 * the student added, each source shown or hidden, coloured and folded away from here, and the
 * external calendars the student added renamed or removed. [lessonCounts] says how many courses
 * each career follows.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@HiltViewModel
class CalendarsViewModel @Inject constructor(
    observeActiveAccount: ObserveActiveAccountUseCase,
    observeCalendarTree: ObserveCalendarTreeUseCase,
    observeCourseSelection: ObserveCourseSelectionUseCase,
    private val updateSettings: UpdateCalendarSettingsUseCase,
    private val manageCalendars: ManageExternalCalendarsUseCase,
    private val calendarRepository: CalendarRepository,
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

    /** A calendar group's switch: shows every source of it unless all already show, then hides them all. */
    fun toggleGroup(node: CalendarGroupNode) {
        setVisible(node.layers.map { it.id }, node.visibility != CalendarGroupVisibility.ALL)
    }

    /** The account's switch: covers its careers, followed programmes, and own sources. */
    fun toggleAccount() {
        val current = tree.value ?: return
        val programmeLayers = current.externalCalendars
            .filter { it.calendar.kind == ExternalCalendarKind.PROGRAMME }
            .flatMap { it.layers }
        val all = current.account.allLayers + programmeLayers
        val allVisible = all.isEmpty() || all.all { it.visible }
        setVisible(all.map { it.id }, !allVisible)
    }

    fun setCollapsed(scope: CalendarScope, collapsed: Boolean) = launch("Folding a calendar group") { account ->
        updateSettings.setCollapsed(account, scope, collapsed)
    }

    fun setColor(id: CalendarId, colorKey: CalendarColorKey?) = launch("Colouring a source") { account ->
        updateSettings.setColor(account, id, colorKey)
    }

    fun renameCalendar(calendarId: String, name: String, label: String? = null) {
        val calendar = tree.value?.externalCalendars?.firstOrNull { it.calendar.id == calendarId }?.calendar ?: return
        val updatedLabel = if (calendar.kind == ExternalCalendarKind.IMPORTED) label else calendar.label
        launch("Renaming an external calendar") { manageCalendars.rename(calendar, name, updatedLabel) }
    }

    fun deleteCalendar(calendarId: String, onDeleted: () -> Unit) = launch("Deleting an external calendar") { account ->
        manageCalendars.delete(account, calendarId)
        onDeleted()
    }

    private val _draft = MutableStateFlow<CalendarEditDraft?>(null)

    /** The edits of the calendar page in edit mode, null while it only shows the calendar. */
    val draft: StateFlow<CalendarEditDraft?> = _draft.asStateFlow()

    /** The next events of [ids], soonest first, at most [limit]. */
    fun upcoming(ids: Set<CalendarId>, limit: Int = UPCOMING_LIMIT): Flow<List<CalendarEvent>> =
        accountId.filterNotNull().flatMapLatest { account ->
            calendarRepository.observeUpcoming(account, LocalDate.now(AppClock.clock), UPCOMING_WINDOW)
        }.map { loadable ->
            (loadable as? Loadable.Loaded)?.value.orEmpty().filter { it.calendarId in ids }.take(limit)
        }

    fun startEdit(unit: CalendarUnit) {
        _draft.value = CalendarEditDraft(
            key = unit.key,
            name = (unit as? CalendarUnit.External)?.node?.calendar?.name.orEmpty(),
            label = (unit as? CalendarUnit.External)?.node?.calendar?.label.orEmpty(),
            colors = unit.layers.associate { it.id to it.colorKey },
        )
    }

    fun editDraft(change: (CalendarEditDraft) -> CalendarEditDraft) {
        _draft.update { it?.let(change) }
    }

    fun cancelEdit() {
        _draft.value = null
    }

    /** Applies the draft's colours and, for an added calendar, its name and label. */
    fun saveEdit(unit: CalendarUnit) {
        val draft = _draft.value?.takeIf { it.key == unit.key } ?: return
        unit.layers.forEach { layer ->
            val color = draft.colors[layer.id]
            if (color != layer.colorKey) setColor(layer.id, color)
        }
        if (unit is CalendarUnit.External) {
            val calendar = unit.node.calendar
            val label = draft.label.trim().takeIf { it.isNotEmpty() }
            if (draft.name.trim() != calendar.name || label != calendar.label) renameCalendar(calendar.id, draft.name.trim(), label)
        }
        _draft.value = null
    }

    private fun launch(what: String, block: suspend (AccountId) -> Unit) {
        viewModelScope.launch {
            val account = accountId.filterNotNull().first()
            runCatching { block(account) }.onFailure { Log.w(TAG, "$what failed", it) }
        }
    }

    private companion object {
        const val STATE_KEEP_ALIVE_MS = 5_000L
        const val UPCOMING_LIMIT = 5
        const val UPCOMING_WINDOW = 400
        const val TAG = "Calendars"
    }
}
