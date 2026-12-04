package it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventEditor

import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarCatalog
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CatalogCalendar
import it.attendance100.mybicocca.domain.model.calendar.CourseLink
import it.attendance100.mybicocca.domain.model.calendar.ExportedFile
import it.attendance100.mybicocca.domain.model.calendar.SeriesScope
import it.attendance100.mybicocca.domain.model.calendar.UserEventSeries
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.DeleteUserEventUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ExportUserEventUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.GetUserEventUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObserveCalendarCatalogUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.SaveUserCalendarUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.SaveUserEventUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.ObserveCourseSelectionUseCase
import it.attendance100.mybicocca.domain.usecase.transcript.ObserveTranscriptRowsUseCase
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.util.UUID
import javax.inject.Inject

/** What the event editor is opened on. */
sealed interface EventEditorRequest {
    /** A new event on [date], from [startMinute] when a time slot was picked. */
    data class New(val date: LocalDate, val startMinute: Int? = null) : EventEditorRequest

    /**
     * The stored row [rowId], opened from its occurrence on [occurrenceDate]. With [only] a
     * repeating series is edited on that day alone ("Solo questo").
     */
    data class Edit(val rowId: String, val occurrenceDate: LocalDate?, val only: Boolean) : EventEditorRequest

    /** A new event like the occurrence of [rowId] starting on [firstDate]. */
    data class Duplicate(val rowId: String, val firstDate: LocalDate) : EventEditorRequest
}

/**
 * The open event editor.
 *
 * @property session The editor page it belongs to, so a page pushed above it and closed again finds
 *   the edits as they were.
 * @property initial What the editor opened with: leaving asks first once [form] differs from it.
 * @property duplicate Whether it opened on a copy of another event, which is lost by leaving even
 *   unchanged.
 * @property createdCalendarId The calendar a failed save already created for the event, which the
 *   next attempt uses instead of creating another.
 */
data class EventEditorState(
    val session: String,
    val target: EditTarget,
    val initial: EventForm,
    val form: EventForm,
    val duplicate: Boolean = false,
    val saving: Boolean = false,
    val saveError: Throwable? = null,
    val createdCalendarId: CalendarId? = null,
) {
    val isNew: Boolean get() = target == EditTarget.New

    /** One occurrence of a series: it keeps the series' calendar and does not repeat on its own. */
    val onlyOccurrence: Boolean get() = target is EditTarget.Occurrence

    val problems: EventProblems get() = form.problems()

    val dirty: Boolean get() = duplicate || !form.sameAs(initial)

    val canSave: Boolean get() = !saving && !problems.any && (isNew || dirty)
}

/** Where the event a save wrote shows: the day and the id of its occurrence. */
data class SavedEvent(val date: LocalDate, val occurrenceId: CalendarEventId, val created: Boolean)

/**
 * Backs the event editor and the actions of a personal event's detail: edit, duplicate, delete and
 * export.
 *
 * The editor keeps a draft until it is saved, so leaving it with edits can ask first, as the
 * calendar editors do. Each draft belongs to the page that opened it ([EventEditorState.session]).
 * Everything is stored on the device, so saving never waits for the network. A student with no
 * calendar that takes events gets one, "Personale", with their first event.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@HiltViewModel
class EventEditorViewModel @Inject constructor(
    observeActiveAccount: ObserveActiveAccountUseCase,
    observeCalendarCatalog: ObserveCalendarCatalogUseCase,
    observeCourseSelection: ObserveCourseSelectionUseCase,
    observeTranscriptRows: ObserveTranscriptRowsUseCase,
    private val getUserEvent: GetUserEventUseCase,
    private val saveUserEvent: SaveUserEventUseCase,
    private val deleteUserEvent: DeleteUserEventUseCase,
    private val saveUserCalendar: SaveUserCalendarUseCase,
    private val exportUserEvent: ExportUserEventUseCase,
) : ViewModel() {

    /** Fresh ids for new events; replaced in tests. */
    internal var newId: () -> String = { UUID.randomUUID().toString() }

    private val account = observeActiveAccount()
        .map { account -> account?.let { it.id to it.academic?.selectedCareerId } }
        .distinctUntilChanged()

    private val accountId: Flow<AccountId?> = account.map { it?.first }.distinctUntilChanged()

    /** The account's calendars; null until they first load. */
    val catalog: StateFlow<CalendarCatalog?> = accountId
        .flatMapLatest { id ->
            if (id == null) flowOf(CalendarCatalog(emptyList(), emptyList())) else observeCalendarCatalog(id)
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), null)

    /**
     * The courses an event can be linked to: those whose lessons the calendar shows, by name, or the
     * plan's courses still to pass while no selection was saved. A course whose name is not known
     * is left out.
     */
    val courses: StateFlow<List<CourseLink>> = account
        .flatMapLatest { pair ->
            val (id, career) = pair ?: return@flatMapLatest flowOf(emptyList())
            if (career == null) return@flatMapLatest flowOf(emptyList())
            linkableCourses(id, career, observeCourseSelection, observeTranscriptRows)
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), emptyList())

    private val _editor = MutableStateFlow<EventEditorState?>(null)
    val editor: StateFlow<EventEditorState?> = _editor.asStateFlow()

    /** The editor page whose event was not found, so it closes. */
    private val _missing = MutableStateFlow<String?>(null)
    val missing: StateFlow<String?> = _missing.asStateFlow()

    private var openJob: Job? = null

    /** The calendar the last new event went into, offered first for the next one. */
    private var lastCalendarId: CalendarId? = null

    /** Opens the editor for [session] on [request]. Opening the session already open keeps its draft. */
    fun open(session: String, request: EventEditorRequest) {
        if (_editor.value?.session == session || _missing.value == session) return
        openJob?.cancel()
        _editor.value = null
        openJob = viewModelScope.launch {
            val state = try {
                stateFor(session, request)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                Log.w(TAG, "Opening the event editor on $request failed", e)
                null
            }
            if (state == null) _missing.value = session else _editor.value = state
        }
    }

    private suspend fun stateFor(session: String, request: EventEditorRequest): EventEditorState? {
        val catalog = catalog.filterNotNull().first()
        return when (request) {
            is EventEditorRequest.New -> {
                val now = LocalDateTime.now(AppClock.clock)
                val form = newEventForm(
                    date = request.date,
                    startMinute = request.startMinute ?: defaultStartMinute(request.date, now),
                    calendarId = defaultCalendar(catalog),
                )
                EventEditorState(session, EditTarget.New, form, form)
            }
            is EventEditorRequest.Edit -> {
                val account = accountId.filterNotNull().first()
                val row = getUserEvent(account, request.rowId) ?: return null
                val target = targetFor(account, row, request) ?: return null
                val form = formFor(target) ?: return null
                EventEditorState(session, target, form, form)
            }
            is EventEditorRequest.Duplicate -> {
                val account = accountId.filterNotNull().first()
                val row = getUserEvent(account, request.rowId) ?: return null
                val master = row.seriesId?.let { getUserEvent(account, it) } ?: row
                val copy = duplicateForm(master, row.takeIf { it.isOverride }, request.firstDate)
                val writable = catalog.writable.map { it.id }
                val form = copy.copy(calendarId = copy.calendarId?.takeIf { it in writable } ?: defaultCalendar(catalog))
                EventEditorState(session, EditTarget.New, form, form, duplicate = true)
            }
        }
    }

    private suspend fun targetFor(account: AccountId, row: UserEventSeries, request: EventEditorRequest.Edit): EditTarget? {
        if (row.isOverride) {
            // A changed occurrence imported without its series stands in for it.
            val master = row.seriesId?.let { getUserEvent(account, it) ?: return null } ?: row
            return EditTarget.Occurrence(master, row.recurrenceDate!!, row)
        }
        val day = request.occurrenceDate
        return if (request.only && day != null && row.isRecurring) {
            EditTarget.Occurrence(row, day, override = null)
        } else {
            EditTarget.Series(row, slotDate = day)
        }
    }

    private fun defaultCalendar(catalog: CalendarCatalog): CalendarId? {
        val writable = catalog.writable.map { it.id }
        return lastCalendarId?.takeIf { it in writable } ?: writable.firstOrNull()
    }

    fun setTitle(title: String) = edit { it.copy(title = title) }

    fun setCalendar(calendarId: CalendarId) = edit { it.copy(calendarId = calendarId) }

    fun setAllDay(allDay: Boolean) = edit { it.copy(allDay = allDay) }

    /** Moves the start, the end following so the event keeps its length. */
    fun setStart(date: LocalDate, time: LocalTime) = edit { it.withStart(date, time) }

    fun setEnd(date: LocalDate, time: LocalTime) = edit { it.copy(endDate = date, endTime = time) }

    fun setRepeat(repeat: RepeatPreset) = edit { it.copy(repeat = repeat) }

    /** Adds [day] to the days a weekly repeat falls on, or takes it out; the start's weekday stays. */
    fun toggleWeekday(day: DayOfWeek) = edit { form ->
        when {
            day == form.startDate.dayOfWeek -> form.copy(weekdays = form.weekdays + day)
            day in form.weekdays -> form.copy(weekdays = form.weekdays - day)
            else -> form.copy(weekdays = form.weekdays + day)
        }
    }

    fun setEnds(ends: RepeatEnd) = edit { it.copy(ends = ends) }

    fun setUntil(until: LocalDate) = edit { it.copy(until = until) }

    fun setCount(count: String) = edit { it.copy(count = count.filter(Char::isDigit).take(3)) }

    fun setCourse(course: CourseLink?) = edit { it.copy(course = course) }

    fun setLocation(location: String) = edit { it.copy(location = location) }

    fun setNotes(notes: String) = edit { it.copy(notes = notes) }

    private fun edit(change: (EventForm) -> EventForm) {
        _editor.update { state ->
            state?.takeUnless { it.saving }?.let { it.copy(form = change(it.form), saveError = null) } ?: state
        }
    }

    /**
     * Saves the event, creating a calendar named [personalName] first when it has none to go in,
     * then calls [onSaved] with where it shows.
     */
    fun save(personalName: String, onSaved: (SavedEvent) -> Unit) {
        val state = _editor.value?.takeIf { it.canSave } ?: return
        _editor.value = state.copy(saving = true, saveError = null)
        viewModelScope.launch {
            var created = state.createdCalendarId
            try {
                val account = accountId.filterNotNull().first()
                val calendarId = state.form.calendarId ?: created ?: run {
                    val catalog = catalog.filterNotNull().first()
                    val color = CalendarColorKey.nextFree(catalog.calendars.filterIsInstance<CatalogCalendar.User>().map { it.colorKey })
                    saveUserCalendar(account, personalName, color).id.also { created = it }
                }
                val (series, scope) = seriesToSave(state.target, state.form, account, calendarId, newId, Instant.now(AppClock.clock))
                val saved = saveUserEvent(series, scope)
                if (state.isNew) lastCalendarId = saved.calendarId
                _editor.update { current ->
                    if (current?.session == state.session) {
                        current.copy(initial = current.form, duplicate = false, saving = false)
                    } else {
                        current
                    }
                }
                val (date, occurrenceId) = savedOccurrence(state.target, saved)
                onSaved(SavedEvent(date, occurrenceId, created = state.isNew))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                Log.w(TAG, "Saving event failed", e)
                val createdId = created
                _editor.update { current ->
                    if (current?.session == state.session) {
                        current.copy(
                            saving = false,
                            saveError = e,
                            createdCalendarId = createdId,
                            form = if (createdId != null && current.form.calendarId == null) current.form.copy(calendarId = createdId) else current.form,
                        )
                    } else {
                        current
                    }
                }
            }
        }
    }

    /**
     * Deletes [event], or with [onlyThis] just its occurrence of a repeating series, then calls
     * [onDeleted]; [onFailed] when the calendar does not let it go.
     */
    fun delete(event: CalendarEvent.UserEvent, onlyThis: Boolean, onDeleted: () -> Unit, onFailed: (Throwable) -> Unit = {}) {
        viewModelScope.launch {
            try {
                val account = accountId.filterNotNull().first()
                when {
                    // A changed occurrence goes alone; its day stays skipped by the series.
                    onlyThis && event.rowId != event.seriesId -> deleteUserEvent(account, event.rowId, SeriesScope.All)
                    onlyThis && event.recurring -> deleteUserEvent(account, event.seriesId, SeriesScope.Only(event.occurrenceDate))
                    else -> deleteUserEvent(account, event.seriesId, SeriesScope.All)
                }
                onDeleted()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                Log.w(TAG, "Deleting event ${event.rowId} failed", e)
                onFailed(e)
            }
        }
    }

    /** The event's series as an iCalendar file; null when it cannot be written. */
    suspend fun export(event: CalendarEvent.UserEvent): ExportedFile? = try {
        exportUserEvent(accountId.filterNotNull().first(), event.rowId)
    } catch (e: CancellationException) {
        throw e
    } catch (e: Throwable) {
        Log.w(TAG, "Exporting event ${event.rowId} failed", e)
        null
    }

    private companion object {
        const val STATE_KEEP_ALIVE_MS = 5_000L
        const val TAG = "EventEditor"
    }
}

/** The linkable courses of [career], sorted by name. */
private fun linkableCourses(
    accountId: AccountId,
    career: CareerId,
    observeCourseSelection: ObserveCourseSelectionUseCase,
    observeTranscriptRows: ObserveTranscriptRowsUseCase,
): Flow<List<CourseLink>> = combine(
    observeCourseSelection(accountId, career),
    observeTranscriptRows(career),
) { selection, rows ->
    val transcript = rows.valueOrNull().orEmpty()
    val names = transcript.mapNotNull { row -> row.activityCode?.let { it to row.activityName } }.toMap()
    val links = if (selection != null) {
        selection.courses.mapNotNull { saved ->
            (saved.added?.name ?: names[saved.activityCode])?.let { CourseLink(saved.activityCode, it) }
        }
    } else {
        transcript
            .filter { it.inStudyPlan && !it.passed && it.activityCode != null }
            .map { CourseLink(it.activityCode!!, it.activityName) }
    }
    links.distinctBy { it.activityCode }.sortedBy { it.name.lowercase() }
}

