package it.attendance100.mybicocca.ui.screen.calendar

import android.util.Log
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.core.observability.Journey
import it.attendance100.mybicocca.core.observability.Source
import it.attendance100.mybicocca.core.observability.Telemetry
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.core.state.map
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarElearningException
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.CalendarTree
import it.attendance100.mybicocca.domain.model.calendar.calendarId
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.courseselection.CalendarCourseSpaces
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.IsCalendarMonthFreshUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObserveCalendarTreeUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObserveDayEventsUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObserveMonthEventsUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.ObserveMonthHydratedUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.PrefetchAdjacentMonthsUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.RefreshCalendarMonthUseCase
import it.attendance100.mybicocca.domain.usecase.calendar.UpdateCalendarSettingsUseCase
import it.attendance100.mybicocca.domain.usecase.courseselection.ObserveCalendarCourseSpacesUseCase
import it.attendance100.mybicocca.ui.screen.calendar.ext.weekStartFor
import it.attendance100.mybicocca.ui.screen.calendar.state.CalendarOneShotEvent
import it.attendance100.mybicocca.ui.screen.calendar.state.CalendarViewMode
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.channels.Channel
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
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.YearMonth
import javax.inject.Inject

/**
 * The e-learning spaces behind calendar events, per career: an event of a career's calendar is
 * resolved with that career's selection and editions, any other with the first career that knows
 * its course.
 */
class CalendarCourseSpacesByCareer(private val byCareer: Map<CareerId, CalendarCourseSpaces>) {
    fun spacesFor(scope: CalendarScope?, activityCode: String, date: LocalDate) =
        (scope as? CalendarScope.Career)?.let { byCareer[it.careerId]?.spacesFor(activityCode, date) }
            ?: byCareer.values.asSequence().map { it.spacesFor(activityCode, date) }.firstOrNull { it.isNotEmpty() }
            ?: emptyList()

    companion object {
        val Empty = CalendarCourseSpacesByCareer(emptyMap())
    }
}

/**
 * Backs the calendar tab: the union of every calendar group of the account the student shows, read
 * month-by-month from the local cache as the source of truth and refreshed per month on demand.
 *
 * Selection state ([viewMode], [selectedMonth], [selectedDay] and [selectedEventId]) is user input
 * persisted through [SavedStateHandle] so it survives process death; [weekStart] derives from the
 * selected day. Cached-data streams: [events] and [dayEvents] expose the visible month and day as
 * [Loadable], so the UI can tell an unloaded cache from an empty one; [eventsByDay] merges the
 * visible month with both neighbours so week and day views spanning month edges render seamlessly;
 * [courseSpaces] resolves an event's course to the e-learning spaces it can open.
 *
 * Hiding is a view concern, applied here: [events], [dayEvents] and [eventsByDay] keep the events
 * of the sources [tree] shows, each once, and wait for the tree before their first value so a
 * hidden source never flashes. [allEvents] and [allDayEvents] keep everything, so [liveEvent] still
 * finds an event of a hidden source opened from search. Only the groups with something shown are
 * synced.
 *
 * Being the initial tab, the calendar also ends the app-start and first-content journeys
 * ([Telemetry.firstContent]): from the cache when the month synced before, else from the network
 * once its first refresh lands (or with that refresh's outcome when it fails).
 */
@OptIn(ExperimentalCoroutinesApi::class)
@HiltViewModel
class CalendarViewModel @Inject constructor(
    private val savedState: SavedStateHandle,
    observeActiveAccount: ObserveActiveAccountUseCase,
    private val observeMonthEvents: ObserveMonthEventsUseCase,
    private val observeDayEvents: ObserveDayEventsUseCase,
    private val observeMonthHydrated: ObserveMonthHydratedUseCase,
    private val isMonthFresh: IsCalendarMonthFreshUseCase,
    private val refreshMonth: RefreshCalendarMonthUseCase,
    private val prefetchAdjacent: PrefetchAdjacentMonthsUseCase,
    observeCalendarCourseSpaces: ObserveCalendarCourseSpacesUseCase,
    observeCalendarTree: ObserveCalendarTreeUseCase,
    private val updateCalendarSettings: UpdateCalendarSettingsUseCase,
) : ViewModel() {

    val viewMode: StateFlow<CalendarViewMode> = savedState
        .getStateFlow(KEY_VIEW_MODE, CalendarViewMode.DAY.name)
        .map { runCatching { CalendarViewMode.valueOf(it) }.getOrDefault(CalendarViewMode.DAY) }
        .stateIn(viewModelScope, SharingStarted.Eagerly, CalendarViewMode.DAY)

    val selectedMonth: StateFlow<YearMonth> = savedState
        .getStateFlow(KEY_MONTH, YearMonth.now(AppClock.clock).toString())
        .map { runCatching { YearMonth.parse(it) }.getOrDefault(YearMonth.now(AppClock.clock)) }
        .stateIn(viewModelScope, SharingStarted.Eagerly, YearMonth.now(AppClock.clock))

    val selectedDay: StateFlow<LocalDate> = savedState
        .getStateFlow(KEY_DAY, LocalDate.now(AppClock.clock).toString())
        .map { runCatching { LocalDate.parse(it) }.getOrDefault(LocalDate.now(AppClock.clock)) }
        .stateIn(viewModelScope, SharingStarted.Eagerly, LocalDate.now(AppClock.clock))

    val weekStart: StateFlow<LocalDate> = selectedDay
        .map { weekStartFor(it) }
        .distinctUntilChanged()
        .stateIn(viewModelScope, SharingStarted.Eagerly, weekStartFor(LocalDate.now(AppClock.clock)))

    val selectedEventId: StateFlow<CalendarEventId?> = savedState
        .getStateFlow<String?>(KEY_SELECTED_EVENT, null)
        .map { it?.let(::CalendarEventId) }
        .stateIn(viewModelScope, SharingStarted.Eagerly, null)

    private val activeAccountId: Flow<AccountId?> = observeActiveAccount()
        .map { it?.id }
        .distinctUntilChanged()

    private val careerIds: Flow<List<CareerId>> = observeActiveAccount()
        .map { account -> account?.academic?.careers.orEmpty().map { it.id } }
        .distinctUntilChanged()

    /**
     * Resolves an event's course to the e-learning spaces the student is enrolled in, letting
     * the event detail offer "Apri corso" whenever the course also exists on e-learning.
     */
    val courseSpaces: StateFlow<CalendarCourseSpacesByCareer> =
        combine(activeAccountId, careerIds) { account, careers -> account to careers }
            .flatMapLatest { (account, careers) ->
                if (account == null || careers.isEmpty()) {
                    flowOf(CalendarCourseSpacesByCareer.Empty)
                } else {
                    combine(careers.map { career -> observeCalendarCourseSpaces(account, career).map { career to it } }) { pairs ->
                        CalendarCourseSpacesByCareer(pairs.toMap())
                    }
                }
            }
            .flowOn(Dispatchers.Default)
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), CalendarCourseSpacesByCareer.Empty)

    /** The account's calendars with their settings; null until they first load. */
    val tree: StateFlow<CalendarTree?> = observeCalendarTree()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), null)

    /** Whether any source is hidden, so the top bar can show the calendar is filtered. */
    val anyHidden: StateFlow<Boolean> = tree
        .map { it?.anyHidden == true }
        .distinctUntilChanged()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), false)

    private val loadedTree: Flow<CalendarTree> = tree.filterNotNull()

    /** The groups with something shown: the ones synced. */
    private val shownScopes: Flow<Set<CalendarScope>> = loadedTree
        .map { tree -> tree.layers.filter { it.visible }.mapNotNullTo(LinkedHashSet()) { it.id.scope } }
        .distinctUntilChanged()

    /** The visible month, hidden sources included. */
    val allEvents: StateFlow<Loadable<List<CalendarEvent>>> =
        combine(activeAccountId, selectedMonth) { a, ym -> a to ym }
            .flatMapLatest { (a, ym) ->
                if (a == null) flowOf(Loadable.Loaded(emptyList()))
                else observeMonthEvents(a, ym)
            }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), Loadable.NotYetLoaded)

    /** The visible month as the student sees it: shown sources, each event once. */
    val events: StateFlow<Loadable<List<CalendarEvent>>> =
        combine(allEvents, loadedTree) { all, tree -> all.map(tree::visible) }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), Loadable.NotYetLoaded)

    /** The visible month and both neighbours by day, as the student sees them. */
    val eventsByDay: StateFlow<Map<LocalDate, List<CalendarEvent>>> =
        combine(activeAccountId, selectedMonth) { a, ym -> a to ym }
            .flatMapLatest { (a, ym) ->
                if (a == null) flowOf(emptyMap())
                else combine(
                    observeMonthEvents(a, ym.minusMonths(1)),
                    observeMonthEvents(a, ym),
                    observeMonthEvents(a, ym.plusMonths(1)),
                    loadedTree,
                ) { prev, curr, next, tree ->
                    tree.visible(
                        prev.valueOrNull().orEmpty() + curr.valueOrNull().orEmpty() + next.valueOrNull().orEmpty(),
                    ).groupBy(CalendarEvent::date)
                }
            }
            .flowOn(Dispatchers.Default)
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), emptyMap())

    /** The selected day, hidden sources included. */
    val allDayEvents: StateFlow<Loadable<List<CalendarEvent>>> =
        combine(activeAccountId, selectedDay) { a, d -> a to d }
            .flatMapLatest { (a, d) ->
                if (a == null) flowOf(Loadable.Loaded(emptyList()))
                else observeDayEvents(a, d)
            }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), Loadable.NotYetLoaded)

    /** The selected day as the student sees it. */
    val dayEvents: StateFlow<Loadable<List<CalendarEvent>>> =
        combine(allDayEvents, loadedTree) { all, tree -> all.map(tree::visible) }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), Loadable.NotYetLoaded)

    private val _syncStatus = MutableStateFlow<SyncStatus>(SyncStatus.Idle)
    val syncStatus: StateFlow<SyncStatus> = _syncStatus.asStateFlow()

    /**
     * Whether the visible month has completed a sync before, so it has cached events to show.
     * Read from the persisted sync stamp: a cache snapshot, not a timing heuristic.
     */
    val monthHydrated: StateFlow<Boolean> =
        combine(activeAccountId, selectedMonth) { a, ym -> a to ym }
            .flatMapLatest { (a, ym) ->
                if (a == null) flowOf(true)
                else observeMonthHydrated(a, ym)
            }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), true)

    /**
     * Whether the visible month has synced before, so the events Room shows for it are its content
     * rather than a cold, empty cache. Unlike [monthHydrated] it starts false, so the screen's
     * content timing never mistakes the initial value for a cached month.
     */
    val monthContentReady: StateFlow<Boolean> =
        combine(activeAccountId, selectedMonth) { a, ym -> a to ym }
            .flatMapLatest { (a, ym) ->
                if (a == null) flowOf(false)
                else observeMonthHydrated(a, ym)
            }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), false)

    /**
     * True until the visible month completes its first-ever sync: the screen keeps the
     * pull-to-refresh indicator pinned over the still-empty calendar.
     */
    val initialLoading: StateFlow<Boolean> =
        combine(monthHydrated, _syncStatus) { hydrated, status ->
            !hydrated && status !is SyncStatus.Failed
        }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), false)

    private var elearningFailureShown = false

    private val oneShotChannel = Channel<CalendarOneShotEvent>(Channel.BUFFERED)
    val oneShotEvents: Flow<CalendarOneShotEvent> = oneShotChannel.receiveAsFlow()

    init {
        viewModelScope.launch {
            combine(activeAccountId.filterNotNull(), selectedMonth, shownScopes) { a, ym, scopes -> Triple(a, ym, scopes) }
                .distinctUntilChanged()
                .collect { (a, ym, scopes) ->
                    val awaitingFirstContent = awaitsFirstContent()
                    val cached = awaitingFirstContent && monthIsCached(a, ym)
                    if (cached) Telemetry.firstContent(Source.CACHE)
                    val failure = runRefresh(a, ym, scopes, force = false)
                    if (awaitingFirstContent && !cached) reportFirstRefresh(failure)
                    launch { runCatching { prefetchAdjacent(a, ym, scopes) } }
                }
        }
    }

    fun selectViewMode(mode: CalendarViewMode) {
        savedState[KEY_VIEW_MODE] = mode.name
    }

    /** Switches the calendar layout from a guided search action (`"Day"`, `"Week"`, `"Month"`). */
    fun setViewModeFromSearch(modeName: String) {
        val mode = when (modeName.trim().lowercase()) {
            "day" -> CalendarViewMode.DAY
            "week" -> CalendarViewMode.WEEK
            "month" -> CalendarViewMode.MONTH
            else -> runCatching { CalendarViewMode.valueOf(modeName.trim().uppercase()) }.getOrNull() ?: return
        }
        selectViewMode(mode)
    }

    /** Selects today's date so the visible day, week, or month pager jumps to today. */
    fun jumpToTodayFromSearch() {
        selectDay(LocalDate.now(AppClock.clock))
    }

    fun selectMonth(yearMonth: YearMonth) {
        savedState[KEY_MONTH] = yearMonth.toString()
    }

    /** Selects [date], keeping the month aligned so [events] and [eventsByDay] always cover the selected day's month. */
    fun selectDay(date: LocalDate) {
        savedState[KEY_DAY] = date.toString()
        val ym = YearMonth.from(date)
        if (ym != selectedMonth.value) savedState[KEY_MONTH] = ym.toString()
    }

    /** Moves the selected day by [deltaDays], the visible week and month snapping along. */
    fun shiftSelectedDay(deltaDays: Long) {
        selectDay(selectedDay.value.plusDays(deltaDays))
    }

    fun shiftSelectedMonth(deltaMonths: Long) {
        selectMonth(selectedMonth.value.plusMonths(deltaMonths))
    }

    fun openEventDetail(id: CalendarEventId) {
        savedState[KEY_SELECTED_EVENT] = id.value
    }

    fun closeEventDetail() {
        savedState[KEY_SELECTED_EVENT] = null
    }

    /**
     * The event [id] among everything loaded for the visible month and the selected day, hidden
     * sources included, in the group that shows it when one does; null when it is in neither.
     */
    fun liveEvent(id: CalendarEventId): CalendarEvent? {
        val tree = tree.value
        val candidates = (allEvents.value.valueOrNull().orEmpty() + allDayEvents.value.valueOrNull().orEmpty()).filter { it.id == id }
        return candidates.firstOrNull { tree?.isVisible(it.calendarId) == true } ?: candidates.firstOrNull()
    }

    /** Shows [calendarId] again, from the detail of an event of a hidden source. */
    fun showCalendar(calendarId: CalendarId) {
        viewModelScope.launch {
            val account = activeAccountId.filterNotNull().first()
            runCatching { updateCalendarSettings.setVisible(account, listOf(calendarId), visible = true) }
                .onFailure { Log.w(TAG, "Showing ${calendarId.value} failed", it) }
        }
    }

    fun pullToRefresh() {
        viewModelScope.launch {
            val account = activeAccountId.filterNotNull().first()
            val scopes = shownScopes.first()
            runRefresh(account, selectedMonth.value, scopes, force = true)
        }
    }

    /**
     * Awaits the month refresh unconditionally (TTL-fresh sources no-op inside) but raises the
     * sync indicator only when network work is actually expected: swiping across already-fresh
     * months must not flash the spinner.
     */
    private suspend fun runRefresh(
        accountId: AccountId,
        yearMonth: YearMonth,
        scopes: Set<CalendarScope>,
        force: Boolean,
    ): Throwable? {
        val showIndicator = force || runCatching { !isMonthFresh(accountId, yearMonth, scopes) }.getOrDefault(true)
        if (showIndicator) _syncStatus.value = SyncStatus.Refreshing
        return runCatching {
            try {
                refreshMonth(accountId, yearMonth, scopes, force)
                elearningFailureShown = false
            } catch (e: CalendarElearningException) {
                onElearningFailure(e, force)
            }
        }
            .onSuccess { _syncStatus.value = SyncStatus.Idle }
            .onFailure {
                Log.w(TAG, "Calendar refresh of $yearMonth failed", it)
                _syncStatus.value = SyncStatus.Failed(it)
                oneShotChannel.trySend(CalendarOneShotEvent.RefreshFailed(it))
            }
            .exceptionOrNull()
    }

    /** Tells about a failure of e-learning alone once, not on every month swiped to, until it syncs again. */
    private fun onElearningFailure(failure: CalendarElearningException, force: Boolean) {
        val cause = failure.cause ?: failure
        Log.w(TAG, "Calendar refreshed without e-learning", cause)
        if (failure.signInNeeded || (elearningFailureShown && !force)) return
        elearningFailureShown = true
        oneShotChannel.trySend(CalendarOneShotEvent.ElearningRefreshFailed(cause))
    }

    /**
     * Whether the app start or a new account's first-content journey is still waiting for the
     * calendar, the initial tab: only then is it worth asking the cache whether content is there.
     */
    private fun awaitsFirstContent(): Boolean =
        Telemetry.isOpen(Journey.APP_START) || Telemetry.isOpen(Journey.FIRST_CONTENT)

    /** Whether [yearMonth] synced before, so Room shows its events before any refresh ends. */
    private suspend fun monthIsCached(accountId: AccountId, yearMonth: YearMonth): Boolean =
        runCatching { observeMonthHydrated(accountId, yearMonth).first() }.getOrDefault(false)

    /**
     * Ends the first-content journeys after the first refresh of a month with nothing cached:
     * its events came from the network, or, when it failed, the journeys end with its outcome.
     */
    private fun reportFirstRefresh(failure: Throwable?) {
        if (failure == null) {
            Telemetry.firstContent(Source.NETWORK)
        } else {
            val outcome = Telemetry.outcomeOf(failure)
            Telemetry.finish(Journey.APP_START, outcome)
            Telemetry.finish(Journey.FIRST_CONTENT, outcome)
        }
    }

    private companion object {
        const val KEY_VIEW_MODE = "calendar_view_mode"
        const val KEY_MONTH = "calendar_year_month"
        const val KEY_DAY = "calendar_selected_day"
        const val KEY_SELECTED_EVENT = "calendar_selected_event_id"
        const val STATE_KEEP_ALIVE_MS = 5_000L
        const val TAG = "Calendar"
    }
}
