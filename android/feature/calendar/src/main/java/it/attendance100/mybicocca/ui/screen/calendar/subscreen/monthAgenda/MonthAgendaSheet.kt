package it.attendance100.mybicocca.ui.screen.calendar.subscreen.monthAgenda

import android.annotation.SuppressLint
import androidx.activity.compose.BackHandler
import androidx.compose.animation.animateColor
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateDp
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.updateTransition
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionOnScreen
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.util.lerp
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupPositionProvider
import androidx.compose.ui.window.PopupProperties
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.isAllDay
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.elearning.course.EnrolledCourse
import it.attendance100.mybicocca.ui.component.modal.sheetScrollClip
import it.attendance100.mybicocca.ui.screen.calendar.ext.colorsFor
import it.attendance100.mybicocca.ui.screen.calendar.ext.timeLabel
import it.attendance100.mybicocca.ui.screen.calendar.ext.locationLine
import it.attendance100.mybicocca.ui.screen.calendar.ext.rememberCurrentTime
import it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventDetail.EventDetailContent
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.Month
import java.time.format.TextStyle
import java.util.Locale
import kotlin.math.roundToInt

private val DisplayLocale = Locale.getDefault()
private const val SheetTopMargin = 64
private const val ExpansionThreshold = 0.5f
private const val ModalProgressThreshold = 0.001f
private const val FabFadeEnd = 0.22f
private val FabEdgePadding = 16.dp
private val CollapsedBottomListPadding = 88.dp
private val ExpandedBottomListPadding = 24.dp

/**
 * Bottom agenda companion of the month view: a sheet pinned to the bottom edge listing
 * the selected day's events, all-day ones first, under an "OGGI"/"SELEZIONATO" date header with
 * the event count, or a "Nessun impegno" placeholder when the day is free.
 *
 * While collapsed (`progress == 0f`) the sheet renders inline inside the calendar tab below
 * [CalendarScreen]'s FAB, so the FAB keeps its natural Material shadow and never flickers across
 * view-mode switches or escapes dialogs and tab transitions. Dragging the sheet upward promotes
 * it into a single full-screen modal popup over the top and bottom bars with a tap-to-dismiss
 * scrim, fading the FAB out cleanly over the first part of the lift and unmounting it so the
 * expanded modal never has a floating or phantom-clickable FAB above it.
 *
 * While expanded, tapping a row toggles it open inline into the full
 * [EventDetailContent]; while collapsed, the same tap opens the event detail sheet. The
 * inline expansion resets whenever the sheet collapses or the day changes.
 *
 * @param progress caller-owned expansion fraction, 0 collapsed to 1 expanded; the sheet
 *   drives it through drags and snap animations.
 * @param presence how present month mode itself is, 0..1: the sheet fades with it and
 *   slides off the bottom edge as it approaches 0.
 * @param sheetHeight measured pixel height of the free region under the month grid that
 *   the collapsed sheet should occupy.
 * @param calendarBoundsOnScreen on-screen bounds of [CalendarScreen]'s root box, used to
 *   align the modal popup pixel-for-pixel with the inline collapsed sheet and FAB.
 * @param modalAllowed whether the expanded modal popup may show above shell chrome.
 * @param onModalVisibleChanged notified when the modal popup has placed over the inline sheet
 *   (true) or been dismissed (false), so the caller can hide its inline FAB behind the scrim.
 * @param modalFab visual handoff of the calendar FAB shown only during the brief initial lift
 *   and final settle (`0 < progress < FabFadeEnd`), unmounted everywhere else.
 */
@SuppressLint("ConfigurationScreenWidthHeight")
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun MonthAgendaSheet(
    selectedDay: LocalDate,
    events: List<CalendarEvent>,
    onEventClick: (CalendarEvent) -> Unit,
    elearningCoursesFor: (CalendarEvent) -> List<EnrolledCourse>,
    onOpenCourse: (CourseId) -> Unit,
    onPickCourseSpace: (CalendarEvent) -> Unit,
    onOpenAssignment: (assignmentId: Int, courseId: Int) -> Unit,
    onOpenReservation: (CalendarEvent) -> Unit,
    /** Live seat totals per exam event id, joined from the bookable-calls list by the shell. */
    examBookingTotals: Map<CalendarEventId, Int> = emptyMap(),
    /** Fired when an exam event's inline expansion opens, so the shell can lazily fetch its total. */
    onExamEventShown: (CalendarEvent.Exam) -> Unit = {},
    progress: Animatable<Float, *>,
    presence: Float,
    bottomNavBarPadding: PaddingValues,
    sheetHeight: Int,
    calendarBoundsOnScreen: Rect?,
    modalAllowed: Boolean,
    onModalVisibleChanged: (Boolean) -> Unit,
    modalFab: @Composable () -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()
    val density = LocalDensity.current
    val configuration = LocalConfiguration.current
    val coroutineScope = rememberCoroutineScope()
    val scheme = MaterialTheme.colorScheme
    val today by rememberCurrentTime()
    val isToday = selectedDay == today.toLocalDate()

    val collapsedPx = (sheetHeight.toFloat() - SheetTopMargin).coerceAtLeast(0f)
    val expandedMaxPx = with(density) { (configuration.screenHeightDp.dp * 0.79f).toPx() }
    val bottomNavPx = with(density) { bottomNavBarPadding.calculateBottomPadding().toPx() }
    val slideOffPx = with(density) { 60.dp.toPx() }
    val rangePx = (expandedMaxPx - collapsedPx).coerceAtLeast(1f)

    val isSheetExpanded by remember(progress) {
        derivedStateOf { progress.value >= ExpansionThreshold }
    }
    var modalDragging by remember { mutableStateOf(false) }
    val showModal by remember(progress) {
        derivedStateOf { progress.value > ModalProgressThreshold || modalDragging }
    }
    var modalPlaced by remember { mutableStateOf(false) }

    val listScrollState = rememberScrollState()
    var expandedEventId by remember { mutableStateOf<CalendarEventId?>(null) }
    LaunchedEffect(isSheetExpanded, selectedDay) {
        if (!isSheetExpanded) expandedEventId = null
    }

    LaunchedEffect(progress) {
        var wasAtEdge = progress.value <= 0f || progress.value >= 1f
        androidx.compose.runtime.snapshotFlow { progress.value }.collect { current ->
            val isAtEdge = current <= 0f || current >= 1f
            if (wasAtEdge != isAtEdge) {
                haptic.feather()
            }
            wasAtEdge = isAtEdge
        }
    }

    BackHandler(enabled = isSheetExpanded && modalAllowed) {
        coroutineScope.launch { progress.animateTo(0f) }
    }

    val onToggleExpand: (CalendarEventId) -> Unit = { id ->
        val expanding = expandedEventId != id
        expandedEventId = if (expanding) id else null
        if (expanding) {
            (events.firstOrNull { it.id == id } as? CalendarEvent.Exam)
                ?.let(onExamEventShown)
        }
    }
    val onDragDelta: (Float) -> Unit = { delta ->
        coroutineScope.launch {
            val next = (progress.value - delta / rangePx).coerceIn(0f, 1f)
            progress.snapTo(next)
        }
    }
    val finishDrag: (Float) -> Unit = { velocity ->
        coroutineScope.launch {
            val target = when {
                velocity < -800f -> 1f
                velocity > 800f -> 0f
                progress.value > 0.5f -> 1f
                else -> 0f
            }
            progress.animateTo(target)
        }
    }

    // Inline collapsed sheet: stays mounted while the modal popup is open so an upward drag
    // started here is never interrupted mid-gesture.
    Box(
        modifier = modifier
            .fillMaxWidth()
            .clipToBounds(),
    ) {
        AgendaSheetSurface(
            selectedDay = selectedDay,
            events = events,
            isToday = isToday,
            onEventClick = onEventClick,
            elearningCoursesFor = elearningCoursesFor,
            onOpenCourse = onOpenCourse,
            onPickCourseSpace = onPickCourseSpace,
            onOpenAssignment = onOpenAssignment,
            onOpenReservation = onOpenReservation,
            examBookingTotals = examBookingTotals,
            isSheetExpanded = false,
            expandedEventId = null,
            onToggleExpand = onToggleExpand,
            listScrollState = listScrollState,
            bottomListPadding = CollapsedBottomListPadding,
            onDragStarted = {},
            onDragDelta = onDragDelta,
            onDragStopped = finishDrag,
            modifier = Modifier
                .fillMaxWidth()
                .layout { measurable, constraints ->
                    val heightPx = collapsedPx.roundToInt()
                    val placeable = measurable.measure(
                        constraints.copy(minHeight = heightPx, maxHeight = heightPx),
                    )
                    layout(placeable.width, placeable.height) { placeable.place(0, 0) }
                }
                .graphicsLayer {
                    translationY = slideOffPx * (1f - presence)
                    alpha = if (modalPlaced) 0f else presence
                },
        )
    }

    if (modalAllowed && showModal) {
        val scrimColor = scheme.scrim
        val showHandoffFab by remember(progress) {
            derivedStateOf { progress.value < FabFadeEnd }
        }
        Popup(
            popupPositionProvider = FullScreenPositionProvider,
            properties = PopupProperties(focusable = false, clippingEnabled = false),
        ) {
            DisposableEffect(Unit) {
                onDispose {
                    modalPlaced = false
                    modalDragging = false
                    onModalVisibleChanged(false)
                }
            }
            var popupOriginOnScreen by remember { mutableStateOf<Offset?>(null) }
            var popupSize by remember { mutableStateOf(IntSize.Zero) }

            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .onGloballyPositioned { coords ->
                        popupOriginOnScreen = coords.positionOnScreen()
                        popupSize = coords.size
                        if (!modalPlaced) {
                            modalPlaced = true
                            onModalVisibleChanged(true)
                        }
                    }
                    .graphicsLayer { alpha = if (modalPlaced) 1f else 0f },
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .graphicsLayer { alpha = progress.value * 0.32f * presence }
                        .background(scrimColor)
                        .clickable(
                            indication = null,
                            interactionSource = remember { MutableInteractionSource() },
                        ) {
                            coroutineScope.launch { progress.animateTo(0f) }
                        },
                )

                val origin = popupOriginOnScreen
                val bounds = calendarBoundsOnScreen
                val collapsedLeftPx = if (origin != null && bounds != null) bounds.left - origin.x else 0f
                val collapsedTopPx = if (origin != null && bounds != null) bounds.top - origin.y else 0f
                val collapsedWidthPx = bounds?.width ?: popupSize.width.toFloat()
                val collapsedHeightPx = bounds?.height ?: (popupSize.height.toFloat() - bottomNavPx).coerceAtLeast(0f)
                val collapsedBottomPx = if (origin != null && bounds != null) {
                    bounds.bottom - origin.y
                } else {
                    (popupSize.height.toFloat() - bottomNavPx).coerceAtLeast(0f)
                }
                val expandedBottomPx = popupSize.height.toFloat()

                AgendaSheetSurface(
                    selectedDay = selectedDay,
                    events = events,
                    isToday = isToday,
                    onEventClick = onEventClick,
                    elearningCoursesFor = elearningCoursesFor,
                    onOpenCourse = onOpenCourse,
                    onPickCourseSpace = onPickCourseSpace,
                    onOpenAssignment = onOpenAssignment,
                    onOpenReservation = onOpenReservation,
                    examBookingTotals = examBookingTotals,
                    isSheetExpanded = isSheetExpanded,
                    expandedEventId = expandedEventId,
                    onToggleExpand = onToggleExpand,
                    listScrollState = listScrollState,
                    bottomListPadding = ExpandedBottomListPadding,
                    onDragStarted = { modalDragging = true },
                    onDragDelta = onDragDelta,
                    onDragStopped = { velocity ->
                        modalDragging = false
                        finishDrag(velocity)
                    },
                    modifier = Modifier
                        .offset {
                            val heightPx = lerp(collapsedPx, expandedMaxPx, progress.value)
                                .coerceAtLeast(0f)
                                .roundToInt()
                            val bottomPx = lerp(collapsedBottomPx, expandedBottomPx, progress.value)
                            IntOffset(
                                x = collapsedLeftPx.roundToInt(),
                                y = (bottomPx - heightPx).roundToInt(),
                            )
                        }
                        .layout { measurable, constraints ->
                            val widthPx = collapsedWidthPx.roundToInt().coerceIn(0, constraints.maxWidth)
                            val heightPx = lerp(collapsedPx, expandedMaxPx, progress.value)
                                .coerceAtLeast(0f)
                                .roundToInt()
                            val placeable = measurable.measure(
                                constraints.copy(
                                    minWidth = widthPx,
                                    maxWidth = widthPx,
                                    minHeight = heightPx,
                                    maxHeight = heightPx,
                                ),
                            )
                            layout(placeable.width, placeable.height) { placeable.place(0, 0) }
                        }
                        .graphicsLayer { alpha = presence },
                )

                if (showHandoffFab) {
                    Box(
                        modifier = Modifier
                            .offset {
                                IntOffset(collapsedLeftPx.roundToInt(), collapsedTopPx.roundToInt())
                            }
                            .size(
                                width = with(density) { collapsedWidthPx.toDp() },
                                height = with(density) { collapsedHeightPx.toDp() },
                            )
                            .padding(FabEdgePadding),
                        contentAlignment = Alignment.BottomEnd,
                    ) {
                        Box(
                            modifier = Modifier
                                .graphicsLayer {
                                    val fabFraction = (1f - progress.value / FabFadeEnd).coerceIn(0f, 1f)
                                    alpha = fabFraction
                                    val scale = lerp(0.82f, 1f, fabFraction)
                                    scaleX = scale
                                    scaleY = scale
                                }
                                .clearAndSetSemantics {},
                        ) {
                            modalFab()
                        }
                    }
                }
            }
        }
    }
}

/**
 * The agenda surface itself. The caller supplies its size and placement via [modifier] so the
 * inline collapsed state and the full-screen modal expansion share one presentation, while
 * vertical drags feed the owner's progress through [onDragStarted]/[onDragDelta]/[onDragStopped].
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun AgendaSheetSurface(
    selectedDay: LocalDate,
    events: List<CalendarEvent>,
    isToday: Boolean,
    onEventClick: (CalendarEvent) -> Unit,
    elearningCoursesFor: (CalendarEvent) -> List<EnrolledCourse>,
    onOpenCourse: (CourseId) -> Unit,
    onPickCourseSpace: (CalendarEvent) -> Unit,
    onOpenAssignment: (assignmentId: Int, courseId: Int) -> Unit,
    onOpenReservation: (CalendarEvent) -> Unit,
    examBookingTotals: Map<CalendarEventId, Int>,
    isSheetExpanded: Boolean,
    expandedEventId: CalendarEventId?,
    onToggleExpand: (CalendarEventId) -> Unit,
    listScrollState: ScrollState,
    bottomListPadding: Dp,
    onDragStarted: () -> Unit,
    onDragDelta: (Float) -> Unit,
    onDragStopped: (Float) -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val draggableState = rememberDraggableState(onDelta = onDragDelta)

    Surface(
        modifier = modifier
            .draggable(
                state = draggableState,
                orientation = Orientation.Vertical,
                onDragStarted = { onDragStarted() },
                onDragStopped = { velocity -> onDragStopped(velocity) },
            ),
        shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp),
        color = scheme.surfaceContainerLow,
        tonalElevation = 4.dp,
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 20.dp),
        ) {
            DragHandle()
            DateLabel(selectedDay = selectedDay, eventCount = events.size, isToday = isToday)
            Spacer(Modifier.height(10.dp))

            if (events.isEmpty()) {
                Text(
                    text = stringResource(R.string.calendar_no_events),
                    color = scheme.onSurfaceVariant,
                    fontSize = 12.sp,
                    modifier = Modifier.padding(vertical = 12.dp),
                )
            } else {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .sheetScrollClip()
                        .verticalScroll(listScrollState),
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                ) {
                    val listed = remember(events) { events.sortedBy { !it.isAllDay } }
                    listed.forEachIndexed { index, e ->
                        AgendaRow(
                            event = e,
                            isFirst = index == 0,
                            isLast = index == listed.lastIndex,
                            isInlineExpanded = expandedEventId == e.id,
                            elearningCourses = elearningCoursesFor(e),
                            examTotalBookings = (e as? CalendarEvent.Exam)
                                ?.let { examBookingTotals[it.id] },
                            onOpenCourse = onOpenCourse,
                            onPickCourseSpace = onPickCourseSpace,
                            onOpenAssignment = onOpenAssignment,
                            onOpenReservation = onOpenReservation,
                            onClick = {
                                if (isSheetExpanded) onToggleExpand(e.id)
                                else onEventClick(e)
                            },
                        )
                    }
                    Spacer(Modifier.height(bottomListPadding))
                }
            }
        }
    }
}

private val FullScreenPositionProvider = object : PopupPositionProvider {
    override fun calculatePosition(
        anchorBounds: IntRect,
        windowSize: IntSize,
        layoutDirection: LayoutDirection,
        popupContentSize: IntSize,
    ): IntOffset = IntOffset.Zero
}

@Composable
private fun DragHandle(modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(20.dp),
        contentAlignment = Alignment.Center,
    ) {
        Box(
            modifier = Modifier
                .width(40.dp)
                .height(4.dp)
                .clip(RoundedCornerShape(2.dp))
                .background(scheme.outlineVariant),
        )
    }
}

@Composable
private fun DateLabel(selectedDay: LocalDate, eventCount: Int, isToday: Boolean) {
    val scheme = MaterialTheme.colorScheme
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(
            text = if (isToday) stringResource(R.string.agenda_date_today) else stringResource(R.string.agenda_date_selected),
            color = scheme.onSurfaceVariant,
            fontSize = 10.sp,
            fontWeight = FontWeight.SemiBold,
            letterSpacing = 0.6.sp,
        )
        Text(
            text = "%d %s".format(selectedDay.dayOfMonth, monthName(selectedDay.monthValue)),
            color = scheme.onSurface,
            fontSize = 22.sp,
            fontWeight = FontWeight.Medium,
            letterSpacing = (-0.2).sp,
        )
        Text(
            text = pluralStringResource(R.plurals.agenda_event_count, eventCount, eventCount),
            color = scheme.onSurfaceVariant,
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            letterSpacing = 0.4.sp,
        )
    }
}

/**
 * One event of the agenda list, in the segmented M3E group scheme the edifici sheet uses:
 * 28dp corners cap the group's ends, 6dp where rows touch. The expanded row morphs into a
 * fully rounded standalone card, rises one tonal step and unfolds [EventDetailContent]
 * under its header while the chevron flips; the event's accent bar stays as the leading
 * edge throughout. The week and day views' stack list reuses it, expanding its events in place
 * the same way.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun AgendaRow(
    event: CalendarEvent,
    isFirst: Boolean,
    isLast: Boolean,
    isInlineExpanded: Boolean,
    elearningCourses: List<EnrolledCourse>,
    examTotalBookings: Int?,
    onOpenCourse: (CourseId) -> Unit,
    onPickCourseSpace: (CalendarEvent) -> Unit,
    onOpenAssignment: (assignmentId: Int, courseId: Int) -> Unit,
    onOpenReservation: (CalendarEvent) -> Unit,
    onClick: () -> Unit,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    val motion = MaterialTheme.motionScheme
    val now by rememberCurrentTime()
    val colors = event.colorsFor(now)
    val transition = updateTransition(isInlineExpanded, label = "agenda_row")
    val topCorner by transition.animateDp(
        transitionSpec = { motion.defaultSpatialSpec() },
        label = "top_corner",
    ) { if (it || isFirst) 28.dp else 6.dp }
    val bottomCorner by transition.animateDp(
        transitionSpec = { motion.defaultSpatialSpec() },
        label = "bottom_corner",
    ) { if (it || isLast) 28.dp else 6.dp }
    val containerColor by transition.animateColor(
        transitionSpec = { motion.defaultEffectsSpec() },
        label = "container_color",
    ) { if (it) scheme.surfaceContainerHigh else scheme.surfaceContainer }
    val arrowRotation by transition.animateFloat(
        transitionSpec = { motion.defaultSpatialSpec() },
        label = "arrow",
    ) { if (it) 180f else 0f }
    val sizeSpec = remember(motion) { motion.defaultSpatialSpec<IntSize>() }

    Surface(
        modifier = Modifier
            .fillMaxWidth()
            .animateContentSize(animationSpec = sizeSpec),
        shape = RoundedCornerShape(
            topStart = topCorner,
            topEnd = topCorner,
            bottomStart = bottomCorner,
            bottomEnd = bottomCorner,
        ),
        color = containerColor,
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(IntrinsicSize.Min),
        ) {
            Box(
                modifier = Modifier
                    .width(3.dp)
                    .fillMaxHeight()
                    .background(colors.accent),
            )
            Column(modifier = Modifier.weight(1f)) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable(onClick = { haptic.tap(); onClick() })
                        .padding(start = 13.dp, top = 16.dp, bottom = 16.dp, end = 16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        Text(
                            text = event.title,
                            style = MaterialTheme.typography.titleMediumEmphasized,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        val parts = listOfNotNull(
                            event.timeLabel(),
                            event.locationLine().takeIf { it.isNotBlank() },
                        ).joinToString(" · ")
                        Text(
                            text = parts,
                            style = MaterialTheme.typography.bodySmall,
                            color = scheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    Icon(
                        imageVector = Icons.Outlined.KeyboardArrowDown,
                        contentDescription = if (isInlineExpanded) stringResource(R.string.agenda_collapse) else stringResource(
                            R.string.agenda_expand
                        ),
                        tint = scheme.onSurfaceVariant,
                        modifier = Modifier
                            .padding(start = 10.dp)
                            .rotate(arrowRotation),
                    )
                }
                if (isInlineExpanded) {
                    EventDetailContent(
                        event = event,
                        elearningCourses = elearningCourses,
                        onOpenCourse = onOpenCourse,
                        onPickCourseSpace = onPickCourseSpace,
                        onOpenAssignment = onOpenAssignment,
                        onOpenReservation = onOpenReservation,
                        modifier = Modifier.padding(start = 13.dp, end = 16.dp, bottom = 16.dp),
                        examTotalBookings = examTotalBookings,
                    )
                }
            }
        }
    }
}

private fun monthName(monthValue: Int): String =
    Month.of(monthValue).getDisplayName(TextStyle.FULL_STANDALONE, DisplayLocale)
