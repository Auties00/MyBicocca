package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport

import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.BundleImportMode
import it.attendance100.mybicocca.domain.model.calendar.BundlePreview
import it.attendance100.mybicocca.domain.model.calendar.BundlePurpose
import it.attendance100.mybicocca.domain.model.calendar.CalendarCatalog
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarFileKind
import it.attendance100.mybicocca.domain.model.calendar.CalendarFileTooLargeException
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CatalogCalendar
import it.attendance100.mybicocca.domain.model.calendar.ImportPlan
import it.attendance100.mybicocca.domain.model.calendar.NewCalendar
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.CommitCalendarImportUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ConsumeCalendarImportUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObserveCalendarCatalogUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObservePendingCalendarImportUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.PreviewCalendarImportUseCase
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
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.time.LocalDate
import java.time.ZoneId
import javax.inject.Inject

/**
 * Backs the calendar import: the files picked or opened with the app, what importing each would
 * do, and the import itself.
 *
 * An iCalendar file goes into a calendar of its own, named and coloured as the file says, unless a
 * calendar was made from it before: then it goes there, so importing it again only brings what
 * changed. Its events that repeat a lesson or an exam already on the device are left out unless
 * the student keeps them. A MyBicocca backup is restored by default, and can come in as a copy; a
 * shared one always comes in as a copy.
 *
 * Nothing is written until [commit], which works each file out again against what is stored then.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@HiltViewModel
class CalendarImportViewModel @Inject constructor(
    observeActiveAccount: ObserveActiveAccountUseCase,
    private val observeCalendarCatalog: ObserveCalendarCatalogUseCase,
    private val previewImport: PreviewCalendarImportUseCase,
    private val commitImport: CommitCalendarImportUseCase,
    observePendingCalendarImport: ObservePendingCalendarImportUseCase,
    private val consumeCalendarImport: ConsumeCalendarImportUseCase,
) : ViewModel() {

    /** Files opened or shared with the app, waiting for the shell to open the import on them. */
    val pendingFiles: StateFlow<List<String>?> = observePendingCalendarImport()
        .stateIn(viewModelScope, SharingStarted.Eagerly, null)

    /** Marks the pending files as taken, once the import is open on them. */
    fun consumePending() = consumeCalendarImport()

    private val account: Flow<Account?> = observeActiveAccount().distinctUntilChanged { a, b -> a?.id == b?.id }

    /** The account's calendars and folders, for the targets and the folder of a new calendar. */
    val catalog: StateFlow<CalendarCatalog?> = account
        .map { it?.id }
        .distinctUntilChanged()
        .flatMapLatest { id -> if (id == null) flowOf(CalendarCatalog(emptyList(), emptyList())) else observeCalendarCatalog(id) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), null)

    private val _state = MutableStateFlow<CalendarImportState?>(null)
    val state: StateFlow<CalendarImportState?> = _state.asStateFlow()

    private var count = 0
    private var addJob: Job? = null
    private val previews = Mutex()

    /** Opens the import page [session] on the files at [uris]; the session already open keeps its files. */
    fun open(session: String, uris: List<String>) {
        if (_state.value?.session == session) return
        addJob?.cancel()
        _state.value = CalendarImportState(session)
        add(uris)
    }

    /** Reads the files at [uris] and adds them to the list, each with what importing it would do. */
    fun add(uris: List<String>) {
        val session = _state.value?.session ?: return
        if (uris.isEmpty()) return
        _state.update { it?.copy(reading = true, failed = false) }
        addJob = viewModelScope.launch {
            try {
                for (uri in uris) {
                    val file = read(uri)
                    if (_state.value?.session != session) return@launch
                    _state.update { it?.copy(files = it.files + file) }
                    preview(file.key, initial = true)
                }
            } finally {
                _state.update { current -> if (current?.session == session) current.copy(reading = false) else current }
            }
        }
    }

    fun remove(key: String) = _state.update { state -> state?.copy(files = state.files.filterNot { it.key == key }) }

    /** Sends an iCalendar file into [target], or into a new calendar with null. */
    fun setTarget(key: String, target: CalendarId?) {
        edit(key) { it.copy(target = target) }
        viewModelScope.launch { preview(key) }
    }

    fun setNewName(key: String, name: String) = edit(key) { it.copy(newName = name.take(NAME_MAX)) }

    fun setColor(key: String, colorKey: CalendarColorKey?) = edit(key) { it.copy(colorKey = colorKey) }

    fun setFolder(key: String, folderId: String?) = edit(key) { it.copy(folderId = folderId) }

    fun setKeepDuplicates(key: String, keep: Boolean) = edit(key) { it.copy(keepDuplicates = keep) }

    fun setMode(key: String, mode: BundleImportMode) {
        edit(key) { it.copy(mode = mode) }
        viewModelScope.launch { preview(key) }
    }

    fun setApplySystemSettings(key: String, apply: Boolean) {
        edit(key) { it.copy(applySystemSettings = apply) }
        viewModelScope.launch { preview(key) }
    }

    /**
     * Imports every file, each worked out again first, then calls [onImported] with how many events
     * came in. A failure stops at the file it happened on and is shown on the page; the files
     * imported before it leave the list, so trying again does not import them twice.
     */
    fun commit(onImported: (Int) -> Unit) {
        val state = _state.value?.takeIf { it.ready } ?: return
        _state.value = state.copy(importing = true, failed = false)
        viewModelScope.launch {
            try {
                val accountId = requireNotNull(account.filterNotNull().first()).id
                for (file in state.files) {
                    val fresh = previews.withLock { planned(accountId, file) }
                    if (!fresh.writes) continue
                    when (val content = fresh.content) {
                        is ImportContent.Ics -> {
                            val plan = checkNotNull(fresh.plan)
                            val newCalendar = if (fresh.target == null) {
                                NewCalendar(fresh.newName.trim().ifEmpty { fresh.defaultName }, fresh.colorKey, fresh.folderId)
                            } else {
                                null
                            }
                            commitImport.ics(accountId, plan, newCalendar, fresh.keepDuplicates)
                        }
                        is ImportContent.Bundle -> commitImport.bundle(accountId, content.file, fresh.mode, fresh.applySystemSettings)
                        is ImportContent.Problem -> Unit
                    }
                    _state.update { current ->
                        if (current?.session != state.session) current
                        else current.copy(
                            files = current.files.filterNot { it.key == file.key },
                            importedEvents = current.importedEvents + fresh.importedEvents,
                        )
                    }
                }
                val imported = _state.value?.takeIf { it.session == state.session }?.importedEvents ?: 0
                _state.update { current -> if (current?.session == state.session) current.copy(importing = false) else current }
                onImported(imported)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                Log.w(TAG, "Importing calendar files failed", e)
                _state.update { current -> if (current?.session == state.session) current.copy(importing = false, failed = true) else current }
            }
        }
    }

    private suspend fun read(uri: String): ImportFileState {
        val key = "file-${count++}"
        val fallbackName = uri.substringAfterLast('/').ifBlank { uri }
        val file = try {
            previewImport.read(uri)
        } catch (e: CancellationException) {
            throw e
        } catch (_: CalendarFileTooLargeException) {
            return ImportFileState(key, fallbackName, ImportContent.Problem(ImportProblem.TOO_LARGE))
        } catch (e: Throwable) {
            Log.w(TAG, "Reading $uri failed", e)
            return ImportFileState(key, fallbackName, ImportContent.Problem(ImportProblem.UNREADABLE))
        }
        val content = when (CalendarFileKind.of(file)) {
            CalendarFileKind.ICS -> ImportContent.Ics(file)
            CalendarFileKind.BUNDLE -> ImportContent.Bundle(file)
            CalendarFileKind.UNKNOWN -> ImportContent.Problem(ImportProblem.NOT_A_CALENDAR)
        }
        return ImportFileState(key, file.name, content)
    }

    /**
     * Works out file [key] again. The first time it also picks where it goes and checks it against
     * the lessons and exams on the device.
     */
    private suspend fun preview(key: String, initial: Boolean = false) {
        val session = _state.value?.session ?: return
        try {
            previews.withLock {
                val file = _state.value?.files?.firstOrNull { it.key == key } ?: return
                val account = account.filterNotNull().first()
                val planned = if (initial) firstPlan(account, file) else planned(account.id, file)
                // Choices made while this ran stay as they are now.
                edit(key) { current ->
                    if (_state.value?.session != session) current
                    else planned.copy(
                        target = if (initial) planned.target else current.target,
                        newName = if (initial) planned.newName else current.newName,
                        folderId = current.folderId,
                        keepDuplicates = current.keepDuplicates,
                        colorKey = if (initial) planned.colorKey else current.colorKey,
                        mode = if (initial) planned.mode else current.mode,
                        applySystemSettings = current.applySystemSettings,
                    )
                }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (_: CalendarFileTooLargeException) {
            edit(key) { it.copy(content = ImportContent.Problem(ImportProblem.TOO_LARGE), plan = null, bundle = null) }
        } catch (e: Throwable) {
            Log.w(TAG, "Previewing $key failed", e)
            edit(key) { it.copy(content = ImportContent.Problem(ImportProblem.UNREADABLE), plan = null, bundle = null) }
        }
    }

    /** [file] as first shown: in the calendar made from it before, else in a new one, with its doubles found. */
    private suspend fun firstPlan(account: Account, file: ImportFileState): ImportFileState {
        val content = file.content as? ImportContent.Ics ?: return planned(
            account.id,
            file.copy(mode = BundleImportMode.RESTORE),
        ).let { planned ->
            // A shared file is always a copy, and so is shown as one.
            if ((planned.bundle as? BundlePreview.Ready)?.purpose == BundlePurpose.SHARE) planned.copy(mode = BundleImportMode.COPY) else planned
        }
        // Read from the store rather than [catalog], which may not show a calendar just imported yet.
        val catalog = observeCalendarCatalog(account.id).first()
        val fresh = previewImport.ics(account.id, content.file, target = null, universityEvents = emptyList())
        val career = account.academic.selectedCareerId
        val university = previewImport.universityEvents(career, fresh, today())
        val target = earlierTarget(catalog, file.name, fresh.source.calendarName)
        val plan = if (target == null && university.isEmpty()) {
            fresh
        } else {
            previewImport.ics(account.id, content.file, target, university)
        }
        val defaultName = fresh.source.calendarName?.trim()?.ifEmpty { null } ?: fileStem(file.name)
        return file.copy(
            target = target,
            newName = defaultName,
            defaultName = defaultName,
            colorKey = fresh.source.colorKey
                ?: CalendarColorKey.nextFree(catalog.calendars.filterIsInstance<CatalogCalendar.User>().map { it.colorKey }),
            plan = plan,
            universityEvents = university,
        )
    }

    /** [file] worked out against what is stored now; a target deleted meanwhile becomes a new calendar. */
    private suspend fun planned(accountId: AccountId, file: ImportFileState): ImportFileState =
        when (val content = file.content) {
            is ImportContent.Ics -> {
                val plan: ImportPlan? = file.target?.let { target ->
                    try {
                        previewImport.ics(accountId, content.file, target, file.universityEvents)
                    } catch (_: IllegalArgumentException) {
                        null
                    }
                }
                if (plan != null) file.copy(plan = plan)
                else file.copy(target = null, plan = previewImport.ics(accountId, content.file, null, file.universityEvents))
            }
            is ImportContent.Bundle -> file.copy(bundle = previewImport.bundle(accountId, content.file, file.mode, file.applySystemSettings))
            is ImportContent.Problem -> file
        }

    private fun edit(key: String, change: (ImportFileState) -> ImportFileState) {
        _state.update { state ->
            state?.copy(files = state.files.map { if (it.key == key) change(it) else it })
        }
    }

    private fun today(): LocalDate = LocalDate.now(AppClock.clock.withZone(ROME))

    private companion object {
        const val STATE_KEEP_ALIVE_MS = 5_000L
        const val NAME_MAX = 60
        const val TAG = "CalendarImport"
        val ROME: ZoneId = ZoneId.of("Europe/Rome")

        /**
         * The calendar a file was imported into before: by its file name, as long as the calendar
         * names agree (Google hands out every private address as "basic.ics"), else by the name of
         * the calendar inside it.
         */
        fun earlierTarget(catalog: CalendarCatalog, fileName: String, icsName: String?): CalendarId? {
            val targets = catalog.writable
            return (
                targets.firstOrNull { entry ->
                    val origin = entry.calendar.origin
                    origin?.fileName == fileName && (icsName == null || (origin.icsName ?: icsName) == icsName)
                } ?: targets.firstOrNull { icsName != null && it.calendar.origin?.icsName == icsName }
                )?.id
        }

        fun fileStem(name: String): String =
            name.replace(Regex("""\.(ics|ical|ifb|icalendar)$""", RegexOption.IGNORE_CASE), "").trim()
    }
}
