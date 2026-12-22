package it.attendance100.mybicocca.ui.screen.calendar

import kotlinx.coroutines.delay
import androidx.compose.ui.layout.boundsInParent
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitEachGesture
import it.attendance100.mybicocca.ui.component.bar.TopBarAction
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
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
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionOnScreen
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.feedback.EmptyState
import it.attendance100.mybicocca.ui.component.feedback.friendlyMessage
import it.attendance100.mybicocca.ui.component.screen.TrackScreenContent
import it.attendance100.mybicocca.ui.screen.calendar.component.CalendarSegmentedControl
import it.attendance100.mybicocca.ui.screen.calendar.component.CalendarsFab
import it.attendance100.mybicocca.ui.screen.calendar.component.DayView
import it.attendance100.mybicocca.ui.screen.calendar.component.MonthView
import it.attendance100.mybicocca.ui.screen.calendar.component.TIMELINE_ZOOM_DEFAULT
import it.attendance100.mybicocca.ui.screen.calendar.component.WeekView
import it.attendance100.mybicocca.ui.screen.calendar.state.CalendarOneShotEvent
import it.attendance100.mybicocca.ui.screen.calendar.state.CalendarViewMode
import it.attendance100.mybicocca.ui.navigation.LocalAppNavigator
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
import it.attendance100.mybicocca.ui.navigation.route.ShellTab
import it.attendance100.mybicocca.ui.navigation.route.tabScreenName
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.monthAgenda.MonthAgendaSheet
import it.attendance100.mybicocca.ui.screen.calendar.theme.ProvideEventPalette
import it.attendance100.mybicocca.ui.screen.calendar.component.EventDetailActions
import it.attendance100.mybicocca.ui.screen.calendar.component.LocalEventDetailActions
import java.time.Instant
import java.time.ZoneId
import it.attendance100.mybicocca.ui.component.feedback.LocalAppSnackbarController

/**
 * The calendar tab: the union of the student's folders (each career's lessons, bookings and
 * deadlines, the account's appointments and library seats, and the folders they added), in the
 * colours they picked for each source and without the ones they hid, switchable between
 * day, week and month layouts through the segmented control on top. Day and week are
 * pinch-zoomable timelines sharing one zoom level; month is a busy-tinted grid with a
 * draggable agenda sheet for the selected day. Mode changes slide the content horizontally toward
 * the picked mode, and the whole tab is pull-to-refresh. Tapping any event opens its detail sheet
 * ([SheetRoute.CalendarEvent]). The FAB opens Calendari ([SheetRoute.Calendars]), where the student
 * shows, hides, colours, shares and adds folders and reaches "Gestisci corsi".
 *
 * A month's first-ever load renders the empty calendar with the refresh indicator pinned
 * for the entire initial fetch (the same language as the e-learning tab), driven by
 * [CalendarViewModel.initialLoading] on top of the plain refreshing status. A failed sync of a
 * month that has nothing cached replaces the calendar with a centered error state and a retry
 * button; a month that synced before keeps its cached events and reports the failure in a
 * snackbar instead.
 *
 * The FAB and the collapsed month agenda sheet both live inline inside the calendar tab's root
 * box, so they clip, fade and slide naturally with tab switches, sub-pages and dialogs without
 * popping or clipping the FAB's shadow. Only while the month agenda sheet is dragged open does it
 * promote to a full-screen modal popup over the top and bottom bars, gated on [isActive],
 * [coverProgress] and the keyboard so the popup never bleeds over shell chrome.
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
    val events by viewModel.events.collectAsStateWithLifecycle()
    val tree by viewModel.tree.collectAsStateWithLifecycle()
    val selectedEventId by viewModel.selectedEventId.collectAsStateWithLifecycle()
    val courseSpaces by viewModel.courseSpaces.collectAsStateWithLifecycle()
    val monthContentReady by viewModel.monthContentReady.collectAsStateWithLifecycle()

    LaunchedEffect(isActive) {
        if (isActive) {
            onProvideTopBarAction(null)
        }
    }

    // Content timing while the calendar is the tab on screen; Room-backed, so late content is cache.
    if (isActive) {
        TrackScreenContent(
            screen = tabScreenName(ShellTab.Calendar),
            loaded = monthContentReady && events is Loadable.Loaded,
            sync = syncStatus,
            cached = true,
        )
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
    LaunchedEffect(viewMode, isActive) {
        if (viewMode != CalendarViewMode.MONTH || !isActive) agendaProgress.snapTo(0f)
    }

    var monthSheetSize by remember { mutableStateOf(IntSize.Zero) }
    var calendarBoundsOnScreen by remember { mutableStateOf<Rect?>(null) }
    var modalOverlayVisible by remember { mutableStateOf(false) }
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

    // The FAB introduces itself with its label, then folds to its icon after a few seconds, or as
    // soon as the student touches anything else on the calendar.
    var fabExpanded by remember { mutableStateOf(true) }
    var fabBounds by remember { mutableStateOf(Rect.Zero) }
    LaunchedEffect(Unit) {
        delay(FAB_EXPANDED_MS)
        fabExpanded = false
    }

    // The month agenda's in-place expansion, shared with the week and day views' stack lists.
    val eventDetailActions = remember(courseSpaces, examBookingTotals, navigator, onOpenCourse, onOpenAssignment, onOpenReservation, onExamEventShown) {
        EventDetailActions(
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
        )
    }

    ProvideEventPalette(tree = tree) {
    CompositionLocalProvider(LocalEventDetailActions provides eventDetailActions) {
        Box(
            modifier = modifier
                .testTag(CalendarTestTags.ROOT)
                .fillMaxSize()
                .pointerInput(Unit) {
                    awaitEachGesture {
                        val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                        if (!fabBounds.contains(down.position)) fabExpanded = false
                    }
                }
                .onGloballyPositioned { coords ->
                    val origin = coords.positionOnScreen()
                    val size = coords.size
                    calendarBoundsOnScreen = Rect(
                        left = origin.x,
                        top = origin.y,
                        right = origin.x + size.width,
                        bottom = origin.y + size.height,
                    )
                }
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
                        )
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
                                )

                                CalendarViewMode.WEEK -> WeekView(
                                    weekStart = weekStart,
                                    eventsByDay = eventsByDay,
                                    onSelectDay = viewModel::selectDay,
                                    onEventClick = { viewModel.openEventDetail(it.id) },
                                    modifier = Modifier.fillMaxSize(),
                                    zoom = timelineZoom,
                                    onZoomChange = { timelineZoom = it },
                                    onOpenDay = { day ->
                                        viewModel.selectDay(day)
                                        viewModel.selectViewMode(CalendarViewMode.DAY)
                                    },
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

            val contentVisible = syncStatus !is SyncStatus.Failed || monthHydrated
            val modalAllowed = isActive && (coverProgress?.value ?: 0f) < 0.01f &&
                    contentVisible && !keyboardOpen
            val showAgendaSheet = contentVisible && agendaPresence > 0.01f

            LaunchedEffect(showAgendaSheet) {
                if (!showAgendaSheet) modalOverlayVisible = false
            }

            if (showAgendaSheet) {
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
                    sheetHeight = monthSheetSize.height,
                    calendarBoundsOnScreen = calendarBoundsOnScreen,
                    modalAllowed = modalAllowed,
                    onModalVisibleChanged = { modalOverlayVisible = it },
                    modalFab = { CalendarsFab(onClick = {}) },
                    modifier = Modifier.align(Alignment.BottomCenter),
                )
            }

            if (contentVisible) {
                CalendarsFab(
                    onClick = { navigator?.navigate(SheetRoute.Calendars) },
                    expanded = fabExpanded,
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .padding(16.dp)
                        .onGloballyPositioned { fabBounds = it.boundsInParent() }
                        .graphicsLayer { alpha = if (modalOverlayVisible) 0f else 1f },
                )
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
}

private const val FAB_EXPANDED_MS = 3_000L
