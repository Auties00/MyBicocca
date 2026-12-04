package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarExport

import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.calendar.BundlePurpose
import it.attendance100.mybicocca.domain.model.calendar.CalendarCatalog
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CatalogCalendar
import it.attendance100.mybicocca.domain.model.calendar.ExportedFile
import it.attendance100.mybicocca.domain.model.calendar.SnapshotRange
import it.attendance100.mybicocca.domain.model.calendar.SystemCalendar
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.DeleteUserCalendarUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ExportCalendar
import it.attendance100.mybicocca.domain.usecase.calendar.ExportCalendarsUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObserveCalendarCatalogUseCase
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.ExperimentalCoroutinesApi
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
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import javax.inject.Inject

/** What an export makes. */
enum class ExportFormat {
    /** iCalendar files for Google, Apple or Outlook. */
    ICS,

    /** A MyBicocca file of some calendars, for another student to import as a copy. */
    SHARE,

    /** A MyBicocca file of everything, to restore here or on the web. */
    BACKUP,
}

/**
 * Text in the app's language for the files: [single] names one file of several calendars,
 * [system] the university calendars, and [examStart] words each exam's start time in a snapshot,
 * with `{time}` standing for it.
 */
data class ExportNames(val single: String, val system: Map<SystemCalendar, String>, val examStart: String)

/**
 * The open export.
 *
 * @property session The export page it belongs to.
 * @property eventCounts How many events each of the student's calendars holds.
 * @property failedMonths The months whose lessons could not be brought up to date on the last try.
 * @property partial Files made without what could not be loaded, kept until the student exports
 *   them anyway or changes what to export.
 */
data class CalendarExportState(
    val session: String,
    val format: ExportFormat = ExportFormat.ICS,
    val selected: Set<CalendarId> = emptySet(),
    val single: Boolean = false,
    val range: SnapshotRange = SnapshotRange.SEMESTER,
    val eventCounts: Map<CalendarId, Int> = emptyMap(),
    val preparing: Boolean = false,
    val failedMonths: List<YearMonth> = emptyList(),
    val partial: PartialExport? = null,
    val failed: Boolean = false,
) {
    /** The settings [partial] was made with. */
    val key: String get() = listOf(format, single, range, selected.map { it.value }.sorted()).toString()
}

class PartialExport(val key: String, val files: List<ExportedFile>)

/**
 * Backs the export of calendars: as iCalendar files, one per calendar or a single one, with the
 * lessons and exams as a snapshot over a stretch of days; or as a MyBicocca file to share or keep.
 *
 * A snapshot brings each month of lessons up to date first. Months that fail are listed, and
 * exporting again exports without them.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@HiltViewModel
class CalendarExportViewModel @Inject constructor(
    observeActiveAccount: ObserveActiveAccountUseCase,
    observeCalendarCatalog: ObserveCalendarCatalogUseCase,
    private val exportCalendars: ExportCalendarsUseCase,
    private val deleteUserCalendar: DeleteUserCalendarUseCase,
) : ViewModel() {

    private val account: Flow<Account?> = observeActiveAccount().distinctUntilChanged { a, b -> a?.id == b?.id }

    val catalog: StateFlow<CalendarCatalog?> = account
        .map { it?.id }
        .distinctUntilChanged()
        .flatMapLatest { id -> if (id == null) flowOf(CalendarCatalog(emptyList(), emptyList())) else observeCalendarCatalog(id) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), null)

    private val _state = MutableStateFlow<CalendarExportState?>(null)
    val state: StateFlow<CalendarExportState?> = _state.asStateFlow()

    /**
     * Opens the export page [session] on [calendarIds], or on every calendar it can export; with
     * [backup] on a backup. The session already open keeps its choices.
     */
    fun open(session: String, calendarIds: List<CalendarId>, backup: Boolean) {
        if (_state.value?.session == session) return
        _state.value = CalendarExportState(session, format = if (backup) ExportFormat.BACKUP else ExportFormat.ICS)
        viewModelScope.launch {
            val catalog = catalog.filterNotNull().first()
            val choices = choices(catalog, ExportFormat.ICS).map { it.id }
            val selected = calendarIds.filter { it in choices }.ifEmpty { choices }.toSet()
            val accountId = account.filterNotNull().first().id
            val counts = catalog.calendars.filterIsInstance<CatalogCalendar.User>().associate { entry ->
                entry.id to (runCatching { deleteUserCalendar.eventCount(accountId, entry.id) }.getOrNull() ?: 0)
            }
            _state.update { current ->
                if (current?.session == session) current.copy(selected = selected, eventCounts = counts) else current
            }
        }
    }

    fun setFormat(format: ExportFormat) = edit { it.copy(format = format) }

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
        val catalog = catalog.value ?: return
        val partial = state.partial?.takeIf { it.key == state.key }
        if (partial != null) {
            _state.update { it?.copy(partial = null, failedMonths = emptyList()) }
            onReady(partial.files)
            return
        }
        val chosen = chosen(state, catalog)
        if (state.format != ExportFormat.BACKUP && chosen.isEmpty()) return
        _state.value = state.copy(preparing = true, failed = false)
        viewModelScope.launch {
            try {
                val account = account.filterNotNull().first()
                var failedMonths = emptyList<YearMonth>()
                val files = when (state.format) {
                    ExportFormat.BACKUP -> listOf(exportCalendars.bundle(account.id, BundlePurpose.BACKUP))
                    ExportFormat.SHARE -> listOf(exportCalendars.bundle(account.id, BundlePurpose.SHARE, chosen.map { it.id }))
                    ExportFormat.ICS -> {
                        val sources = chosen.mapNotNull { (it as? CatalogCalendar.System)?.calendar?.source }.toSet()
                        val university = if (sources.isEmpty()) {
                            null
                        } else {
                            exportCalendars.universityEvents(account.academic.selectedCareerId, state.range.datesFrom(today()), sources)
                        }
                        failedMonths = university?.failedMonths.orEmpty()
                        exportCalendars.ics(
                            accountId = account.id,
                            chosen = chosen.map { ExportCalendar(it.id, names.nameOf(it), it.colorKey) },
                            universityEvents = university?.events.orEmpty(),
                            examStart = names.examStart,
                            singleName = names.single.takeIf { state.single },
                        )
                    }
                }
                if (failedMonths.isNotEmpty()) {
                    _state.update { current ->
                        if (current?.session != state.session) current
                        else current.copy(preparing = false, failedMonths = failedMonths, partial = PartialExport(state.key, files))
                    }
                    return@launch
                }
                _state.update { current -> if (current?.session == state.session) current.copy(preparing = false) else current }
                onReady(files)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                Log.w(TAG, "Exporting calendars failed", e)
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

    private fun ExportNames.nameOf(entry: CatalogCalendar): String = when (entry) {
        is CatalogCalendar.User -> entry.calendar.name
        is CatalogCalendar.System -> system[entry.calendar] ?: entry.calendar.name
    }

    companion object {
        private const val STATE_KEEP_ALIVE_MS = 5_000L
        private const val TAG = "CalendarExport"
        private val ROME: ZoneId = ZoneId.of("Europe/Rome")

        /** The calendars [format] can export: lessons, exams and the student's own as .ics, their own otherwise. */
        fun choices(catalog: CalendarCatalog, format: ExportFormat): List<CatalogCalendar> = catalog.calendars.filter { entry ->
            when (entry) {
                is CatalogCalendar.User -> format != ExportFormat.BACKUP
                is CatalogCalendar.System -> format == ExportFormat.ICS && entry.calendar in SNAPSHOT_CALENDARS
            }
        }

        fun chosen(state: CalendarExportState, catalog: CalendarCatalog): List<CatalogCalendar> =
            choices(catalog, state.format).filter { it.id in state.selected }

        private val SNAPSHOT_CALENDARS = setOf(SystemCalendar.LESSONS, SystemCalendar.EXAMS)
    }
}
