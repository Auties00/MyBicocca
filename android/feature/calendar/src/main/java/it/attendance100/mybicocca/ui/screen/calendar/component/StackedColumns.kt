package it.attendance100.mybicocca.ui.screen.calendar.component

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.layout.Measurable
import androidx.compose.ui.layout.MeasureScope
import androidx.compose.ui.layout.Placeable
import androidx.compose.ui.layout.layoutId
import androidx.compose.ui.platform.LocalLocale
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.ui.screen.calendar.ext.colorsFor
import it.attendance100.mybicocca.ui.screen.calendar.ext.rememberCurrentTime
import it.attendance100.mybicocca.ui.screen.calendar.state.DayLayout
import it.attendance100.mybicocca.ui.screen.calendar.state.LaidOutEvent
import it.attendance100.mybicocca.ui.screen.calendar.state.StackBox
import it.attendance100.mybicocca.ui.screen.calendar.state.StackOverflow
import it.attendance100.mybicocca.ui.screen.calendar.state.isStacked
import it.attendance100.mybicocca.ui.screen.calendar.state.shownHeights
import it.attendance100.mybicocca.ui.screen.calendar.state.spanOf
import it.attendance100.mybicocca.ui.screen.calendar.state.stackBoxes
import it.attendance100.mybicocca.ui.screen.calendar.state.stackFrame
import it.attendance100.mybicocca.ui.screen.calendar.state.stackGroups
import it.attendance100.mybicocca.ui.screen.calendar.state.stackOverflow
import java.time.LocalDate
import kotlin.math.roundToInt

/*
 * What the week and the day timelines share for overlaps too narrow for lanes: the stacks, their
 * "+N", the group taps that open a stack's list from any of its cards, and the list itself with
 * its focus hand-back. See [stackBoxes] for the rules, ported from the web app.
 */

/** A "+N" sits above every card, its own column's and the next one's it may reach at large text. */
private const val PLUS_Z_INDEX = 500f

/** Identity of a drawn card or "+N" across a timeline's columns: its day and its event. */
internal fun stackKey(day: LocalDate, event: CalendarEvent): String = "$day|${event.id.value}"

/** Identity of a day column itself, the focus hand-back's last resort. */
internal fun columnKey(day: LocalDate): String = "$day|column"

/** One day column's stacking at the current column width and zoom. */
internal class StackPlan(
    val day: LocalDate,
    val layout: DayLayout,
    val boxes: List<StackBox>,
    /** Per card: whether its cluster stacks here; a laned cluster ignores [boxes]. */
    val stacked: List<Boolean>,
    /** Per card: how much stays in sight above the next one drawn over it. */
    val shown: List<Double>,
    /** Per card: the "+N" whose list it opens, or null to open its own event. */
    val groups: List<Int?>,
) {
    private val overflows = HashMap<Int, StackOverflow>()

    fun overflow(plus: Int): StackOverflow = overflows.getOrPut(plus) { stackOverflow(layout.items, boxes, plus) }

    fun key(index: Int): String = stackKey(day, layout.items[index].event)

    /** Keys of everything drawn: laned cards, stacked cards left in sight, "+N"s and the column. */
    fun drawnKeys(): List<String> =
        layout.items.indices.filter { !stacked[it] || !boxes[it].hidden }.map(::key) + columnKey(day)
}

/** [day]'s [layout] stacked for a column [columnWidth] dp wide, one minute [minuteDp] tall. */
internal fun stackPlan(day: LocalDate, layout: DayLayout, origin: Int, minuteDp: Double, columnWidth: Double): StackPlan {
    val boxes = stackBoxes(layout.items, origin, minuteDp)
    val stacked = layout.items.map { isStacked(it, columnWidth) }
    return StackPlan(
        day = day,
        layout = layout,
        boxes = boxes,
        stacked = stacked,
        shown = shownHeights(boxes),
        groups = stackGroups(layout.items, boxes) { stacked[it] },
    )
}

/**
 * The open stack list of one timeline: an immutable snapshot of the events it lists, taken when it
 * opens, so nothing in it changes while it is open whatever data arrives. Its day and event ids are
 * saved too, so a list open across recreation is rebuilt once from the data then, and frozen again.
 * Also where focus goes back once it closes: the control that opened it ("+N" or card) while it is
 * drawn, else the "+N" of the same pile, else the list's day column.
 */
@Stable
internal class StackListState(openDay: String?, openList: List<String>?) {
    var openDay by mutableStateOf(openDay)
        private set
    var openList by mutableStateOf(openList)
        private set
    var snapshot by mutableStateOf<List<CalendarEvent>?>(null)
    var opener by mutableStateOf<String?>(null)
        private set
    var pile by mutableStateOf<String?>(null)
        private set
    var column by mutableStateOf<String?>(null)
        private set
    var refocus by mutableStateOf(false)
    val focusRequester = FocusRequester()

    /** Opens [events], the pile of the "+N" keyed [plusKey], from the control keyed [openerKey]. */
    fun open(day: LocalDate, events: List<CalendarEvent>, openerKey: String, plusKey: String) {
        openDay = day.toString()
        openList = ArrayList(events.map { it.id.value })
        snapshot = events
        opener = openerKey
        pile = plusKey
        column = columnKey(day)
        refocus = false
    }

    /** Closes the list; focus goes back once the timeline's window has it again. */
    fun close(returnFocus: Boolean = true) {
        openDay = null
        openList = null
        snapshot = null
        refocus = returnFocus
    }

    /** The opener while it is drawn, else the "+N" of its pile while that is, else the list's day column. */
    fun focusTarget(drawn: Set<String>): String? =
        opener?.takeIf { it in drawn } ?: pile?.takeIf { it in drawn } ?: column?.takeIf { it in drawn }

    companion object {
        val Saver = listSaver<StackListState, Any?>(
            save = { listOf(it.openDay, it.openList?.let { list -> ArrayList(list) }) },
            restore = {
                @Suppress("UNCHECKED_CAST")
                StackListState(it[0] as String?, it[1] as List<String>?)
            },
        )
    }
}

@Composable
internal fun rememberStackListState(): StackListState =
    rememberSaveable(saver = StackListState.Saver) { StackListState(null, null) }

/** A stacked card or "+N": its frame in dp within its day column, and its place in the pile. */
internal data class StackTag(
    val column: Int,
    val left: Double,
    val top: Double,
    val width: Double,
    val height: Double,
    val zIndex: Float,
    val grows: Boolean,
    /** In the page's last column a widened "+N" grows toward the start, from the column's end. */
    val lastColumn: Boolean = false,
    val inset: Double = 0.0,
)

internal class PositionedItem(val placeable: Placeable, val x: Int, val y: Int, val zIndex: Float)

/** A day column's own focus target, behind its cards ([DayColumnAnchor]). */
internal data class ColumnAnchorTag(val column: Int)

/** Measures a day column's anchor to the whole column, [columnPx] wide and [height] tall, behind every card. */
internal fun measureColumnAnchor(measurable: Measurable, tag: ColumnAnchorTag, columnPx: Int, height: Int): PositionedItem =
    PositionedItem(
        placeable = measurable.measure(Constraints.fixed(columnPx.coerceAtLeast(1), height.coerceAtLeast(1))),
        x = tag.column * columnPx,
        y = 0,
        zIndex = -1f,
    )

/**
 * A day column as one focusable spot named for its day ("Lunedì 15 giugno"), filling the column
 * behind its cards: one stop per day in TalkBack and keyboard order, ahead of the day's cards, and
 * where focus returns when a stack's list closes with neither its opener nor its "+N" on screen.
 */
@Composable
private fun DayColumnAnchor(day: LocalDate, column: Int, focus: Modifier) {
    val label = longDayLabel(day, LocalLocale.current.platformLocale)
    Box(
        modifier = Modifier
            .layoutId(ColumnAnchorTag(column))
            .then(focus)
            .semantics { contentDescription = label }
            .focusable(),
    )
}

/**
 * Measures a stacked card or "+N" in columns [columnPx] wide. A "+N" grows past its box rather than
 * clip its count at large text sizes; in the page's last column it is anchored to the column's end,
 * so it grows toward the start and the page edge never cuts it.
 */
internal fun MeasureScope.measureStacked(measurable: Measurable, tag: StackTag, columnPx: Int): PositionedItem {
    val w = (tag.width * density).roundToInt().coerceAtLeast(1)
    val h = (tag.height * density).roundToInt().coerceAtLeast(1)
    val placeable = measurable.measure(
        if (tag.grows) Constraints(minWidth = w, minHeight = h) else Constraints.fixed(w, h),
    )
    val start = tag.column * columnPx + (tag.left * density).roundToInt()
    val x = if (tag.grows && tag.lastColumn && placeable.width > w) {
        ((tag.column + 1) * columnPx - (tag.inset * density).roundToInt() - placeable.width).coerceAtLeast(0)
    } else start
    return PositionedItem(
        placeable = placeable,
        x = x,
        y = (tag.top * density).roundToInt(),
        zIndex = tag.zIndex,
    )
}

/**
 * One day column's cards for a timeline layout: laned cards through [lanedCard], stacked ones
 * framed with [StackTag]s ([leadInset]/[inset] from the column's edges), each "+N" in its stack's
 * last place, and in a stack with a "+N" every card opening that stack's list. The card or "+N"
 * whose key is [focusTarget] takes the list's focus hand-back.
 */
@Composable
internal fun StackColumnContent(
    plan: StackPlan,
    column: Int,
    columnWidth: Double,
    leadInset: Double,
    inset: Double,
    state: StackListState,
    focusTarget: String?,
    onEventClick: (CalendarEvent) -> Unit,
    lastColumn: Boolean = false,
    lanedCard: @Composable (item: LaidOutEvent, modifier: Modifier) -> Unit,
) {
    val columnFocus = if (columnKey(plan.day) == focusTarget) Modifier.focusRequester(state.focusRequester) else Modifier
    DayColumnAnchor(plan.day, column, columnFocus)
    plan.layout.items.forEachIndexed { index, item ->
        key(plan.day, item.event.id) {
            val itemKey = plan.key(index)
            val focus = if (itemKey == focusTarget) Modifier.focusRequester(state.focusRequester) else Modifier
            when {
                !plan.stacked[index] -> lanedCard(item, focus)
                !plan.boxes[index].hidden ->
                    StackedItem(plan, index, columnWidth, leadInset, inset, state, onEventClick, focus, column, lastColumn)
            }
        }
    }
}

/** A stacked card left in sight, or the "+N" drawn in a stack's last place. */
@Composable
private fun StackedItem(
    plan: StackPlan,
    index: Int,
    columnWidth: Double,
    leadInset: Double,
    inset: Double,
    state: StackListState,
    onEventClick: (CalendarEvent) -> Unit,
    focus: Modifier,
    column: Int,
    lastColumn: Boolean,
) {
    val now by rememberCurrentTime()
    val item = plan.layout.items[index]
    val itemKey = plan.key(index)
    val box = plan.boxes[index]
    val frame = stackFrame(item, box, columnWidth, leadInset, inset)
    val more = box.more
    val tag = StackTag(
        column = column,
        left = frame.left,
        top = box.top,
        width = frame.width,
        height = box.height,
        zIndex = if (more != null) PLUS_Z_INDEX else 1f + index,
        grows = more != null,
        lastColumn = lastColumn,
        inset = inset,
    )
    // Opens the pile of the "+N" at [plus], snapshotting its events, from the control keyed [opener].
    val open = { plus: Int, opener: String ->
        state.open(plan.day, plan.overflow(plus).listed.map { plan.layout.items[it].event }, opener, plan.key(plus))
    }
    if (more != null) {
        val overflow = plan.overflow(index)
        StackMoreButton(
            event = item.event,
            widthDp = frame.width,
            count = more,
            counted = remember(plan, index) { overflow.counted.map { plan.layout.items[it].event } },
            onClick = { open(index, itemKey) },
            modifier = Modifier
                .layoutId(tag)
                .then(focus),
        )
    } else {
        val group = plan.groups[index]
        val groupLabel = group?.let {
            val listed = plan.overflow(it).listed
            pluralStringResource(
                R.plurals.calendar_stack_member_label,
                listed.size,
                eventAccessibleName(item.event, now),
                listed.indexOf(index) + 1,
                listed.size,
            )
        }
        EventCard(
            event = item.event,
            onClick = {
                if (group != null) open(group, itemKey) else onEventClick(item.event)
            },
            stacked = true,
            strip = plan.shown[index] < box.height,
            groupLabel = groupLabel,
            modifier = Modifier
                .layoutId(tag)
                .then(focus),
        )
    }
}

/**
 * The open stack list, if any, with its focus hand-back. Its events expand in place as the month
 * agenda's do, with the calendar tab's [LocalEventDetailActions]; an action that leaves for another
 * screen (a course, a booking) closes the list first. [onOpenDay] adds "Apri giorno" (the week
 * view); the day view passes null, being that day already.
 */
@Composable
internal fun StackListHost(
    state: StackListState,
    eventsByDay: Map<LocalDate, List<CalendarEvent>>,
    focusTarget: String?,
    onOpenDay: ((LocalDate) -> Unit)?,
) {
    val windowFocused = LocalWindowInfo.current.isWindowFocused
    // The list is a window of its own: once the timeline's window has focus again, put it back on
    // the control that opened it.
    LaunchedEffect(state.refocus, windowFocused, state.openList, focusTarget) {
        if (state.refocus && windowFocused && state.openList == null) {
            // Nothing of the pile left on screen: let focus be rather than hold a stale request.
            if (focusTarget != null) {
                withFrameNanos { }
                runCatching { state.focusRequester.requestFocus() }
            }
            state.refocus = false
        }
    }

    val day = state.openDay?.let(LocalDate::parse) ?: return
    val ids = state.openList ?: return
    // The snapshot; after recreation, rebuilt once from the data of that moment and frozen.
    val listed = state.snapshot ?: remember(ids, day) {
        val byId = eventsByDay[day].orEmpty().associateBy { it.id.value }
        ids.mapNotNull(byId::get).also { state.snapshot = it }
    }
    if (listed.isEmpty()) {
        LaunchedEffect(Unit) { state.close(returnFocus = false) }
        return
    }
    EventListModal(
        title = pluralStringResource(R.plurals.calendar_event_count, listed.size, listed.size),
        subtitle = stackListSubtitle(day, listed),
        events = listed,
        actions = LocalEventDetailActions.current.after { state.close(returnFocus = false) },
        onDismiss = { state.close() },
        onOpenDay = onOpenDay?.let { open ->
            {
                state.close(returnFocus = false)
                open(day)
            }
        },
    )
}

/**
 * The "+N" drawn in a stack's last place, standing for its card and the [count]` - 1` it counts,
 * drawn as the rest of THIS stack: a card like the ones over it, in [event]'s swatch one step
 * stronger ([EventColorVariant.containerHover][it.attendance100.mybicocca.ui.screen.calendar.theme.EventColorVariant.containerHover]),
 * with the same 3dp accent stripe, corners and lift, and in the swatch's ink, SemiBold,
 * left-aligned and centred down its height: the count ("+12"), with the word ("+12 altri") where
 * the box is at least 72dp wide. A button whose name starts with what it shows ("+4 altri, dalle
 * 08:30 alle 11:00"), with a 2dp focus ring for keyboard users; it grows rather than clip at large
 * text sizes.
 */
@Composable
private fun StackMoreButton(
    event: CalendarEvent,
    widthDp: Double,
    count: Int,
    counted: List<CalendarEvent>,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    val now by rememberCurrentTime()
    val colors = event.colorsFor(now)
    val shape = RoundedCornerShape(6.dp)
    var focused by remember { mutableStateOf(false) }
    val span = spanOf(counted)
    val label = when {
        span == null -> pluralStringResource(R.plurals.calendar_more_events_at_label, count, count, "")
        span.first == span.last -> pluralStringResource(
            R.plurals.calendar_more_events_at_label, count, count, clockTime(span.first),
        )
        else -> pluralStringResource(
            R.plurals.calendar_more_events_range_label, count, count, clockTime(span.first), clockTime(span.last),
        )
    }
    val countText = stringResource(R.string.calendar_more_events, count)
    val wordText = pluralStringResource(R.plurals.calendar_more_events_short, count, count)
    val textStyle = TextStyle(
        fontSize = 12.sp,
        lineHeight = 12.sp,
        fontWeight = FontWeight.SemiBold,
        fontFeatureSettings = "tnum",
        lineHeightStyle = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.Both),
    )
    Box(
        modifier = modifier
            .shadow(elevation = 3.dp, shape = shape)
            .clip(shape)
            .background(scheme.surface)
            .background(colors.containerHover)
            .drawBehind { drawRect(colors.accent, size = Size(3.dp.toPx(), size.height)) }
            .border(
                width = if (focused) 2.dp else 1.dp,
                color = if (focused) scheme.primary else scheme.surface,
                shape = shape,
            )
            .onFocusChanged { focused = it.isFocused }
            .clickable(role = Role.Button, onClick = { haptic.tap(); onClick() })
            .semantics { contentDescription = label },
        contentAlignment = Alignment.CenterStart,
    ) {
        Row(
            modifier = Modifier
                .padding(start = 7.dp, end = 4.dp)
                .clearAndSetSemantics { },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = if (widthDp >= 72.0) wordText else countText,
                color = colors.onContainer,
                style = textStyle,
                maxLines = 1,
                softWrap = false,
            )
        }
    }
}
