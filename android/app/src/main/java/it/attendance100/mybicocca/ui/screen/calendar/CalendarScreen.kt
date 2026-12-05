package it.attendance100.mybicocca.ui.screen.calendar

import it.attendance100.mybicocca.ui.component.bar.TopBarAction
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.feedback.EmptyState
import it.attendance100.mybicocca.ui.component.feedback.friendlyMessage
import it.attendance100.mybicocca.ui.screen.calendar.component.CalendarSegmentedControl
import it.attendance100.mybicocca.ui.screen.calendar.component.CalendarsButton
import it.attendance100.mybicocca.ui.screen.calendar.component.DayView
import it.attendance100.mybicocca.ui.screen.calendar.component.MonthView
import it.attendance100.mybicocca.ui.screen.calendar.component.TIMELINE_ZOOM_DEFAULT
import it.attendance100.mybicocca.ui.screen.calendar.component.TodayFab
import it.attendance100.mybicocca.ui.screen.calendar.component.WeekView
import it.attendance100.mybicocca.ui.screen.calendar.state.CalendarOneShotEvent
import it.attendance100.mybicocca.ui.screen.calendar.state.CalendarViewMode
import it.attendance100.mybicocca.ui.navigation.LocalAppNavigator
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.monthAgenda.MonthAgendaSheet
import it.attendance100.mybicocca.ui.screen.calendar.theme.ProvideEventPalette
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import it.attendance100.mybicocca.ui.component.feedback.LocalAppSnackbarController

/**
 * The calendar tab: the student's unified schedule (lessons, booked exams, assignment
 * deadlines, segreteria appointments, library seat reservations and their own events, in the
 * colours they picked for each calendar and without the calendars they hid), switchable between
 * day, week and month layouts through the segmented control on top. Day and week are
 * pinch-zoomable timelines sharing one zoom level; month is a busy-tinted grid with a
 * draggable agenda sheet for the selected day. A "Vai a oggi" FAB floats whenever today is
 * off-screen; a long press on an empty hour of the day or week opens the event editor
 * ([SheetRoute.EventEditor]) there. Mode changes
 * slide the content horizontally toward the picked mode, and the whole tab is pull-to-refresh.
 * Tapping any event opens its detail sheet ([SheetRoute.CalendarEvent]). The button beside the
 * segmented control opens Calendari ([SheetRoute.Calendars]), where the student shows, hides,
 * colours and files their calendars and reaches "Gestisci corsi"; a dot on it says a calendar
 * is hidden.
 *
 * A month's first-ever load renders the empty calendar with the refresh indicator pinned
 * for the entire initial fetch (the same language as the e-learning tab), driven by
 * [CalendarViewModel.initialLoading] on top of the plain refreshing status. A failed sync of a
 * month that has nothing cached replaces the calendar with a centered error state and a retry
 * button; a month that synced before keeps its cached events and reports the failure in a
 * snackbar instead.
 *
 * The agenda sheet and the FAB draw in their own popup windows, which no in-content cover
 * can clip — they would bleed over anything composed above the tab — so the screen hides
 * them itself: they show only while this is the visible tab, no shell chrome covers it,
 * the keyboard is closed and the error state is not replacing the calendar.
 *
 * @param isActive true only while this is the visible tab. The shell keeps every tab
 *   composed in its pager cache, so per-tab chrome must be claimed on each activation
 *   rather than once on composition; the calendar has no top bar action and clears it there.
 * @param coverProgress how far shell-level chrome covers the tab — the max of the
 *   sub-page transition and the search-overlay open fraction, 0 when the tab root is
 *   fully on top. Gating the popups on it hides them the instant a sub-page push/pop or a
 *   search open begins, in both directions and during predictive back. Null means no
 *   shell hosts the screen (previews) and counts as settled.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun CalendarScreen(
    modifier: Modifier = Modifier,
    isActive: Boolean = true,
    coverProgress: State<Float>? = null,
    onProvideTopBarAction: (TopBarAction?) -> Unit = {},
    onOpenCourse: (CourseId) -> Unit = {},
    onOpenAssignment: (assignmentId: Int, courseId: Int) -> Unit = { _, _ -> },
    onOpenReservation: (CalendarEvent) -> Unit = {},
    /** Live seat totals per exam event id, joined from the bookable-calls list by the shell. */
    examBookingTotals: Map<CalendarEventId, Int> = emptyMap(),
    /** Fired when an exam event's detail becomes visible, so the shell can lazily fetch its total. */
    onExamEventShown: (CalendarEvent.Exam) -> Unit = {},
    bottomNavBarPadding: PaddingValues,
    viewModel: CalendarViewModel = hiltViewModel(
        checkNotNull(
            LocalViewModelStoreOwner.current
        ) {
            "No ViewModelStoreOwner was provided via LocalViewModelStoreOwner"
        }, null
    ),
) {
    val haptic = rememberHapticManager()
    val navigator = LocalAppNavigator.current
    val viewMode by viewModel.viewMode.collectAsStateWithLifecycle()
    val selectedDay by viewModel.selectedDay.collectAsStateWithLifecycle()
    val selectedMonth by viewModel.selectedMonth.collectAsStateWithLifecycle()
    val weekStart by viewModel.weekStart.collectAsStateWithLifecycle()
    val syncStatus by viewModel.syncStatus.collectAsStateWithLifecycle()
    val initialLoading by viewModel.initialLoading.collectAsStateWithLifecycle()
    val monthHydrated by viewModel.monthHydrated.collectAsStateWithLifecycle()
    val snackbar = LocalAppSnackbarController.current
    val syncFailedMsg = stringResource(R.string.calendar_sync_failed)
    val eventsByDay by viewModel.eventsByDay.collectAsStateWithLifecycle()
    // The event sheet resolves its event from these lists: keep them subscribed while the tab is
    // shown, so a tapped event opens with its data instead of an empty first frame.
    viewModel.allEvents.collectAsStateWithLifecycle()
    viewModel.allDayEvents.collectAsStateWithLifecycle()
    val catalog by viewModel.catalog.collectAsStateWithLifecycle()
    val anyHidden by viewModel.anyHidden.collectAsStateWithLifecycle()
    val selectedEventId by viewModel.selectedEventId.collectAsStateWithLifecycle()
    val courseSpaces by viewModel.courseSpaces.collectAsStateWithLifecycle()

    LaunchedEffect(isActive) {
        if (isActive) {
            onProvideTopBarAction(null)
        }
    }

    LaunchedEffect(Unit) {
        viewModel.oneShotEvents.collect { event ->
            when (event) {
                is CalendarOneShotEvent.RefreshFailed ->
                    if (viewModel.monthHydrated.value) snackbar.showError(syncFailedMsg, event.cause)
                CalendarOneShotEvent.RequireSignIn -> Unit
            }
        }
    }

    val pullState = rememberPullToRefreshState()
    val agendaProgress = remember { Animatable(0f) }
    val agendaPresence by animateFloatAsState(
        targetValue = if (viewMode == CalendarViewMode.MONTH) 1f else 0f,
        animationSpec = MaterialTheme.motionScheme.defaultSpatialSpec(),
        label = "agenda_presence",
    )
    LaunchedEffect(viewMode) {
        if (viewMode != CalendarViewMode.MONTH) agendaProgress.snapTo(0f)
    }

    // A long press on an empty hour opens the editor on a new event there.
    val onCreateAt: ((LocalDate, Int) -> Unit)? = navigator?.let { nav ->
        { day, minute ->
            haptic.longPress()
            nav.navigate(SheetRoute.EventEditor(date = day.toString(), startMinute = minute))
        }
    }

    var monthSheetSize by remember { mutableStateOf(IntSize.Zero) }
    var timelineZoom by rememberSaveable { mutableFloatStateOf(TIMELINE_ZOOM_DEFAULT) }
    var showDatePicker by rememberSaveable { mutableStateOf(false) }

    // Re-tapping the already-selected segment opens a date picker to jump the calendar to any
    // day; confirming snaps the selection (and the month/week derived from it) to that date.
    if (showDatePicker) {
        val datePickerState = rememberDatePickerState(
            initialSelectedDateMillis = selectedDay.atStartOfDay(ZoneId.of("UTC")).toInstant()
                .toEpochMilli()
        )

        DatePickerDialog(
            onDismissRequest = { showDatePicker = false },
            confirmButton = {
                TextButton(onClick = {
                    haptic.tap()
                    datePickerState.selectedDateMillis?.let { millis ->
                        val date =
                            Instant.ofEpochMilli(millis).atZone(ZoneId.of("UTC")).toLocalDate()
                        viewModel.selectDay(date)
                    }
                    showDatePicker = false
                }) {
                    Text(stringResource(R.string.common_confirm))
                }
            },
            dismissButton = {
                TextButton(onClick = {
                    haptic.tap()
                    showDatePicker = false
                }) {
                    Text(stringResource(R.string.common_cancel))
                }
            }
        ) {
            DatePicker(state = datePickerState)
        }
    }

    ProvideEventPalette(catalog = catalog) {
        Box(
            modifier = modifier
                .testTag(CalendarTestTags.ROOT)
                .fillMaxSize()
        ) {
            PullToRefreshBox(
                isRefreshing = syncStatus is SyncStatus.Refreshing || initialLoading,
                onRefresh = viewModel::pullToRefresh,
                state = pullState,
                modifier = Modifier.fillMaxSize(),
            ) {
                val failure = (syncStatus as? SyncStatus.Failed)?.takeUnless { monthHydrated }
                if (failure != null) {
                    EmptyState(
                        icon = Icons.Outlined.CloudOff,
                        title = stringResource(R.string.calendar_sync_failed),
                        body = stringResource(failure.cause.friendlyMessage()),
                        action = { RetryButton(onClick = viewModel::pullToRefresh) },
                        modifier = Modifier.testTag(CalendarTestTags.STATE_ERROR),
                    )
                } else {
                    Column(
                        modifier = Modifier
                            .testTag(CalendarTestTags.STATE_CONTENT)
                            .fillMaxSize()
                    ) {
                        Spacer(Modifier.height(16.dp))
                        Row(
                            modifier = Modifier.padding(horizontal = 20.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            CalendarSegmentedControl(
                                viewMode = viewMode,
                                selectedDay = selectedDay,
                                weekStart = weekStart,
                                selectedMonth = selectedMonth,
                                onSelect = { mode ->
                                    if (mode == viewMode) {
                                        showDatePicker = true
                                    } else {
                                        viewModel.selectViewMode(mode)
                                    }
                                },
                                horizontalPadding = 0.dp,
                                modifier = Modifier.weight(1f),
                            )
                            CalendarsButton(
                                anyHidden = anyHidden,
                                onClick = { navigator?.navigate(SheetRoute.Calendars) },
                            )
                        }
                        Spacer(Modifier.height(16.dp))

                        val viewSpatial = MaterialTheme.motionScheme.defaultSpatialSpec<IntOffset>()
                        val viewEffects = MaterialTheme.motionScheme.defaultEffectsSpec<Float>()
                        AnimatedContent(
                            targetState = viewMode,
                            transitionSpec = {
                                val forward = targetState.ordinal > initialState.ordinal
                                val dir = if (forward) 1 else -1
                                (slideInHorizontally(viewSpatial) { it * dir / 6 } + fadeIn(
                                    viewEffects
                                )) togetherWith
                                        (slideOutHorizontally(viewSpatial) { -it * dir / 6 } + fadeOut(
                                            viewEffects
                                        ))
                            },
                            label = "calendar_view_transition",
                            modifier = Modifier.fillMaxSize()
                        ) { mode ->
                            when (mode) {
                                CalendarViewMode.DAY -> DayView(
                                    selectedDay = selectedDay,
                                    eventsByDay = eventsByDay,
                                    onSelectDay = viewModel::selectDay,
                                    onEventClick = { viewModel.openEventDetail(it.id) },
                                    modifier = Modifier.fillMaxSize(),
                                    zoom = timelineZoom,
                                    onZoomChange = { timelineZoom = it },
                                    onLongPressSlot = onCreateAt,
                                )

                                CalendarViewMode.WEEK -> WeekView(
                                    weekStart = weekStart,
                                    eventsByDay = eventsByDay,
                                    onSelectDay = viewModel::selectDay,
                                    onEventClick = { viewModel.openEventDetail(it.id) },
                                    modifier = Modifier.fillMaxSize(),
                                    zoom = timelineZoom,
                                    onZoomChange = { timelineZoom = it },
                                    onLongPressSlot = onCreateAt,
                                )

                                CalendarViewMode.MONTH -> MonthView(
                                    yearMonth = selectedMonth,
                                    selectedDay = selectedDay,
                                    eventsByDay = eventsByDay,
                                    onSelectDay = viewModel::selectDay,
                                    onSelectMonth = viewModel::selectMonth,
                                    onEventClick = { viewModel.openEventDetail(it.id) },
                                    onMonthSheetSizeChanged = { monthSheetSize = it },
                                    modifier = Modifier.fillMaxSize(),
                                )
                            }
                        }
                    }
                }
            }

            val keyboardOpen = androidx.compose.foundation.layout.WindowInsets.ime
                .asPaddingValues()
                .calculateBottomPadding() > 0.dp

            val chromeVisible = isActive && (coverProgress?.value ?: 0f) < 0.01f &&
                    (syncStatus !is SyncStatus.Failed || monthHydrated)

            if (chromeVisible && agendaPresence > 0.01f && !keyboardOpen) {
                MonthAgendaSheet(
                    selectedDay = selectedDay,
                    events = (eventsByDay[selectedDay] ?: emptyList()),
                    onEventClick = { viewModel.openEventDetail(it.id) },
                    elearningCoursesFor = { event -> courseSpaces.coursesFor(event) },
                    onOpenCourse = onOpenCourse,
                    onPickCourseSpace = { event ->
                        event.activityCode?.let {
                            navigator?.navigate(SheetRoute.CourseSpacePicker(it, event.date.toString()))
                        }
                    },
                    onOpenAssignment = onOpenAssignment,
                    onOpenReservation = onOpenReservation,
                    examBookingTotals = examBookingTotals,
                    onExamEventShown = onExamEventShown,
                    progress = agendaProgress,
                    presence = agendaPresence,
                    bottomNavBarPadding = bottomNavBarPadding,
                    sheetHeight = monthSheetSize.height
                )
            }

            if (chromeVisible && !keyboardOpen) {
                androidx.compose.runtime.key(agendaPresence > 0.01f) {
                    TodayFab(
                        viewMode = viewMode,
                        selectedDay = selectedDay,
                        weekStart = weekStart,
                        selectedMonth = selectedMonth,
                        agendaProgress = agendaProgress.value,
                        bottomNavBarPadding = bottomNavBarPadding,
                        onJumpToToday = { viewModel.selectDay(LocalDate.now(AppClock.clock)) },
                    )
                }
            }

            // An event tap (or a search hit) selects an event; the detail itself is a sheet route
            // on the shell's back stack, so it gets the shared modal behaviour and survives process
            // death there. The selection is consumed once the sheet is opened.
            LaunchedEffect(selectedEventId, navigator) {
                val id = selectedEventId ?: return@LaunchedEffect
                if (navigator != null) {
                    navigator.navigate(SheetRoute.CalendarEvent(id.value))
                    viewModel.closeEventDetail()
                }
            }
        }
    }
}
