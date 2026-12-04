package it.attendance100.mybicocca.ui.screen.calendar.component

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.calendar.isAllDay
import it.attendance100.mybicocca.ui.screen.calendar.CalendarTestTags
import it.attendance100.mybicocca.ui.screen.calendar.ext.colorsFor
import it.attendance100.mybicocca.ui.screen.calendar.ext.compactLabel
import it.attendance100.mybicocca.ui.screen.calendar.ext.rememberCurrentTime
import java.time.LocalDate
import java.time.temporal.ChronoUnit

private val ChipHeight = 20.dp
private val ChipGap = 2.dp
private val StripBottomPadding = 6.dp

/** Below this column width a chip shows the event's short label instead of its title. */
private val CompactChipWidth = 50.dp

/** The lines the strip above the timeline of [days] needs. */
fun allDayLines(days: List<LocalDate>, eventsByDay: Map<LocalDate, List<CalendarEvent>>): Int =
    allDayRows(days, eventsByDay).maxOfOrNull { it.size } ?: 0

/**
 * The all-day events of each of [days], in order, by line. An event over several days keeps the
 * line it takes on the first of them, so its chips meet; a line it leaves free on a day is null.
 * Events that begin earlier or run longer take the top lines.
 */
fun allDayRows(days: List<LocalDate>, eventsByDay: Map<LocalDate, List<CalendarEvent>>): List<List<CalendarEvent?>> {
    var previous = emptyMap<CalendarEventId, Int>()
    return days.map { day ->
        val events = eventsByDay[day].orEmpty().filter { it.isAllDay }
        val lines = mutableMapOf<Int, CalendarEvent>()
        val placed = mutableMapOf<CalendarEventId, Int>()
        val (continuing, rest) = events.partition { event -> event.spanKey?.let(previous::containsKey) == true }
        continuing.forEach { event ->
            val key = checkNotNull(event.spanKey)
            lines[previous.getValue(key)] = event
            placed[key] = previous.getValue(key)
        }
        rest.sortedWith(compareBy<CalendarEvent>({ it.spanFirst }, { -it.spanLength })).forEach { event ->
            val line = generateSequence(0) { it + 1 }.first { it !in lines }
            lines[line] = event
            event.spanKey?.let { placed[it] = line }
        }
        previous = placed
        List((lines.keys.maxOrNull() ?: -1) + 1) { lines[it] }
    }
}

/** What the days of one event over several days share. */
private val CalendarEvent.spanKey: CalendarEventId?
    get() = (this as? CalendarEvent.UserEvent)?.occurrenceId

private val CalendarEvent.spanFirst: LocalDate
    get() = (this as? CalendarEvent.UserEvent)?.firstDate ?: date

private val CalendarEvent.spanLength: Long
    get() = (this as? CalendarEvent.UserEvent)?.let { ChronoUnit.DAYS.between(it.firstDate, it.lastDate) } ?: 0L

/** Height of an [AllDayStrip] of [lines] lines; nothing when there are none. */
fun allDayStripHeight(lines: Int): Dp =
    if (lines <= 0) 0.dp else ChipHeight * lines + ChipGap * (lines - 1) + StripBottomPadding

/**
 * The events that fill a day, as chips above the day and week timelines, one column per day of
 * [days] lined up with the timeline's columns. Every column keeps [lines] lines so the pages of a
 * swipe line up; an event over several days runs edge to edge between its columns, its accent
 * only where it starts.
 */
@Composable
fun AllDayStrip(
    days: List<LocalDate>,
    eventsByDay: Map<LocalDate, List<CalendarEvent>>,
    lines: Int,
    onEventClick: (CalendarEvent) -> Unit,
    modifier: Modifier = Modifier,
) {
    if (lines <= 0) return
    Row(
        modifier = modifier
            .testTag(CalendarTestTags.ALL_DAY_STRIP)
            .fillMaxWidth()
            .height(allDayStripHeight(lines))
            .padding(bottom = StripBottomPadding),
    ) {
        val rowsByDay = remember(days, eventsByDay) { allDayRows(days, eventsByDay) }
        rowsByDay.forEach { rows ->
            Column(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight(),
                verticalArrangement = Arrangement.spacedBy(ChipGap),
            ) {
                rows.take(lines).forEach { event ->
                    if (event == null) {
                        Spacer(Modifier.height(ChipHeight))
                    } else {
                        AllDayChip(event = event, onClick = { onEventClick(event) })
                    }
                }
            }
        }
    }
}

/**
 * One all-day event: the timeline card's language at a single line, a container tinted with the
 * event's swatch behind a 3dp accent stripe, dimmed and struck through when cancelled.
 */
@Composable
private fun AllDayChip(event: CalendarEvent, onClick: () -> Unit) {
    val haptic = rememberHapticManager()
    val now by rememberCurrentTime()
    val colors = event.colorsFor(now)
    val user = event as? CalendarEvent.UserEvent
    val before = user?.continuesBefore == true
    val after = user?.continuesAfter == true
    val cancelled = event.status == EventStatus.CANCELLED
    val corner = 6.dp
    val shape = RoundedCornerShape(
        topStart = if (before) 0.dp else corner,
        bottomStart = if (before) 0.dp else corner,
        topEnd = if (after) 0.dp else corner,
        bottomEnd = if (after) 0.dp else corner,
    )
    BoxWithConstraints(
        modifier = Modifier
            .fillMaxWidth()
            .height(ChipHeight)
            .padding(start = if (before) 0.dp else 1.dp, end = if (after) 0.dp else 1.dp)
            .clip(shape)
            .background(colors.container.copy(alpha = if (cancelled) 0.55f else 1f))
            .clickable(onClick = { haptic.tap(); onClick() }),
        contentAlignment = Alignment.CenterStart,
    ) {
        if (!before) {
            Box(
                modifier = Modifier
                    .width(3.dp)
                    .fillMaxHeight()
                    .background(colors.accent.copy(alpha = if (cancelled) 0.45f else 1f)),
            )
        }
        Text(
            text = if (maxWidth < CompactChipWidth) event.compactLabel() else event.title,
            modifier = Modifier.padding(start = if (before) 4.dp else 7.dp, end = 4.dp),
            color = colors.onContainer,
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            textDecoration = if (cancelled) TextDecoration.LineThrough else TextDecoration.None,
        )
    }
}
