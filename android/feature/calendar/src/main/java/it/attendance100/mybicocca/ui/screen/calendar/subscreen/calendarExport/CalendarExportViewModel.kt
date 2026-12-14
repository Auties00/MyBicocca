package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarExport

import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarLayer
import it.attendance100.mybicocca.domain.model.calendar.CalendarTree
import it.attendance100.mybicocca.domain.model.calendar.EventSource
import it.attendance100.mybicocca.domain.model.calendar.ExportedFile
import it.attendance100.mybicocca.domain.model.calendar.SnapshotRange
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ExportCalendar
import it.attendance100.mybicocca.domain.usecase.calendar.ExportCalendarsUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObserveCalendarTreeUseCase
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import javax.inject.Inject

/**
 * Text in the app's language for the files: [single] names one file of several sources, [sources]
 * each source, and [examStart] words each exam's start time, with `{time}` standing for it.
 */
data class ExportNames(val single: String, val sources: Map<EventSource, String>, val examStart: String)

/** A source the export can take: lessons or exams of one calendar group. */
data class ExportChoice(val layer: CalendarLayer, val groupName: String)

/**
 * The open export.
 *
 * @property session The export page it belongs to.
 * @property failedMonths The months whose lessons could not be brought up to date on the last try.
 * @property partial Files made without what could not be loaded, kept until the student exports
 *   them anyway or changes what to export.
 */
data class CalendarExportState(
    val session: String,
    val selected: Set<CalendarId> = emptySet(),
    val single: Boolean = false,
    val range: SnapshotRange = SnapshotRange.SEMESTER,
    val preparing: Boolean = false,
    val failedMonths: List<YearMonth> = emptyList(),
    val partial: PartialExport? = null,
    val failed: Boolean = false,
) {
    /** The settings [partial] was made with. */
    val key: String get() = listOf(single, range, selected.map { it.value }.sorted()).toString()
}

class PartialExport(val key: String, val files: List<ExportedFile>)

/**
 * Backs the export of the calendar as iCalendar files: a snapshot of the lessons and exams of the
 * folders chosen over a stretch of days, one file per source or a single one. Each month of
 * lessons is brought up to date first; months that fail are listed, and exporting again exports
 * without them.
 */
@HiltViewModel
class CalendarExportViewModel @Inject constructor(
    observeActiveAccount: ObserveActiveAccountUseCase,
    observeCalendarTree: ObserveCalendarTreeUseCase,
    private val exportCalendars: ExportCalendarsUseCase,
) : ViewModel() {

    private val accountId: Flow<AccountId?> = observeActiveAccount().map { it?.id }.distinctUntilChanged()

    val tree: StateFlow<CalendarTree?> = observeCalendarTree()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), null)

    private val _state = MutableStateFlow<CalendarExportState?>(null)
    val state: StateFlow<CalendarExportState?> = _state.asStateFlow()

    /**
     * Opens the export page [session] on [calendarIds], or on every source it can export. The
     * session already open keeps its choices.
     */
    fun open(session: String, calendarIds: List<CalendarId>) {
        if (_state.value?.session == session) return
        _state.value = CalendarExportState(session)
        viewModelScope.launch {
            val tree = tree.filterNotNull().first()
            val choices = choices(tree).map { it.layer.id }
            val selected = calendarIds.filter { it in choices }.ifEmpty { choices }.toSet()
            _state.update { current -> if (current?.session == session) current.copy(selected = selected) else current }
        }
    }

    fun toggle(calendarId: CalendarId) = edit { state ->
        state.copy(selected = if (calendarId in state.selected) state.selected - calendarId else state.selected + calendarId)
    }

    fun setSingle(single: Boolean) = edit { it.copy(single = single) }

    fun setRange(range: SnapshotRange) = edit { it.copy(range = range) }

    /**
     * Makes the files and hands them to [onReady]. When some lessons could not be loaded nothing is
     * handed over: the page says which, and the next call hands over the files made without them.
     */
    fun export(names: ExportNames, onReady: (List<ExportedFile>) -> Unit) {
        val state = _state.value?.takeIf { !it.preparing } ?: return
        val tree = tree.value ?: return
        val partial = state.partial?.takeIf { it.key == state.key }
        if (partial != null) {
            _state.update { it?.copy(partial = null, failedMonths = emptyList()) }
            onReady(partial.files)
            return
        }
        val chosen = choices(tree).filter { it.layer.id in state.selected }
        if (chosen.isEmpty()) return
        _state.value = state.copy(preparing = true, failed = false)
        viewModelScope.launch {
            try {
                val account = accountId.filterNotNull().first()
                val events = exportCalendars.universityEvents(account, state.range.datesFrom(today()), chosen.map { it.layer.id }.toSet())
                val files = exportCalendars.ics(
                    chosen = chosen.map { ExportCalendar(it.layer.id, names.nameOf(it), it.layer.colorKey) },
                    events = events.events,
                    examStart = names.examStart,
                    singleName = names.single.takeIf { state.single },
                )
                if (events.failedMonths.isNotEmpty()) {
                    _state.update { current ->
                        if (current?.session != state.session) current
                        else current.copy(preparing = false, failedMonths = events.failedMonths, partial = PartialExport(state.key, files))
                    }
                    return@launch
                }
                _state.update { current -> if (current?.session == state.session) current.copy(preparing = false) else current }
                onReady(files)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                Log.w(TAG, "Exporting the calendar failed", e)
                _state.update { current -> if (current?.session == state.session) current.copy(preparing = false, failed = true) else current }
            }
        }
    }

    /** Reports that the files made could not be saved or shared. */
    fun reportFailure() = edit { it.copy(failed = true) }

    private fun edit(change: (CalendarExportState) -> CalendarExportState) {
        _state.update { state -> state?.takeUnless { it.preparing }?.let { change(it).copy(failed = false) } ?: state }
    }

    private fun today(): LocalDate = LocalDate.now(AppClock.clock.withZone(ROME))

    private fun ExportNames.nameOf(choice: ExportChoice): String =
        "${choice.groupName} · ${sources[choice.layer.source] ?: choice.layer.source.code}"

    companion object {
        private const val STATE_KEEP_ALIVE_MS = 5_000L
        private const val TAG = "CalendarExport"
        private val ROME: ZoneId = ZoneId.of("Europe/Rome")

        /** What can be exported: the lessons and exams of every calendar group, in list order. */
        fun choices(tree: CalendarTree): List<ExportChoice> =
            tree.account.careers.flatMap { career -> career.layers.map { ExportChoice(it, career.name) } }
                .plus(tree.externalCalendars.flatMap { node -> node.layers.map { ExportChoice(it, node.calendar.name) } })
                .filter { it.layer.source == EventSource.LESSON || it.layer.source == EventSource.EXAM }

        fun chosen(state: CalendarExportState, tree: CalendarTree): List<ExportChoice> =
            choices(tree).filter { it.layer.id in state.selected }
    }
}
