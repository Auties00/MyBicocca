package it.attendance100.mybicocca.ui.screen.calendar.component

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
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
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.domain.model.calendar.isAllDay
import it.attendance100.mybicocca.ui.screen.calendar.CalendarTestTags
import it.attendance100.mybicocca.ui.screen.calendar.ext.colorsFor
import it.attendance100.mybicocca.ui.screen.calendar.ext.compactLabel
import it.attendance100.mybicocca.ui.screen.calendar.ext.rememberCurrentTime
import java.time.LocalDate

private val ChipHeight = 20.dp
private val ChipGap = 2.dp
private val StripBottomPadding = 6.dp

/** Below this column width a chip shows the event's short label instead of its title. */
private val CompactChipWidth = 50.dp

/** The most all-day events any of [days] holds: the lines the strip above their timeline needs. */
fun allDayLines(days: Iterable<LocalDate>, eventsByDay: Map<LocalDate, List<CalendarEvent>>): Int =
    days.maxOfOrNull { day -> eventsByDay[day].orEmpty().count { it.isAllDay } } ?: 0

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
        days.forEach { day ->
            Column(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight(),
                verticalArrangement = Arrangement.spacedBy(ChipGap),
            ) {
                eventsByDay[day].orEmpty().filter { it.isAllDay }.take(lines).forEach { event ->
                    AllDayChip(event = event, onClick = { onEventClick(event) })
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
