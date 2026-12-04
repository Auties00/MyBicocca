package it.attendance100.mybicocca.ui.screen.calendar.component

import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.layoutId
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.ui.screen.calendar.ext.rememberCurrentTime
import it.attendance100.mybicocca.ui.screen.calendar.ext.visibleWeekDays
import it.attendance100.mybicocca.ui.screen.calendar.state.layoutDay
import java.time.LocalDate

/**
 * Event-card layer of the week timeline: one custom layout hosts seven day columns, each
 * event card framed from its minute range and lane fractions scaled into its day's
 * column width. The vertical window is [window], shared with the hour gutter and pre-fitted
 * to every loaded event, so all seven columns sit on one scale and nothing lands outside the
 * drawn area; hourly grid lines draw behind with odd hours fading at low zoom, and the now
 * indicator appears when the visible week contains today. A long press on an empty stretch calls
 * [onLongPressSlot] with its day and the half hour it falls in.
 */
@Composable
fun WeekEventsLayer(
    weekStart: LocalDate,
    eventsByDay: Map<LocalDate, List<CalendarEvent>>,
    onEventClick: (CalendarEvent) -> Unit,
    modifier: Modifier = Modifier,
    minuteHeight: Dp = TimelineMinuteHeightDefault,
    window: IntRange = TimelineWindowStart..TimelineWindowEnd,
    onLongPressSlot: ((LocalDate, Int) -> Unit)? = null,
) {
    val latestLongPress by rememberUpdatedState(onLongPressSlot)
    val scheme = MaterialTheme.colorScheme
    val days = remember(weekStart) { visibleWeekDays(weekStart) }
    val now by rememberCurrentTime()
    val today = now.toLocalDate()
    val pxPerMinute = with(LocalDensity.current) { minuteHeight.toPx() }
    val perDay = remember(days, eventsByDay, window) {
        days.associateWith { layoutDay(eventsByDay[it].orEmpty(), window) }
    }
    val gridColor = scheme.outline.copy(alpha = 0.5f)
    val nowColor = scheme.primary
    val oddGridAlpha = oddHourAlphaFor(minuteHeight)

    Layout(
        modifier = modifier
            .fillMaxWidth()
            .height(timelineHeightFor(minuteHeight, window))
            .then(
                if (onLongPressSlot == null) {
                    Modifier
                } else {
                    Modifier.pointerInput(perDay, days, pxPerMinute) {
                        detectTapGestures(onLongPress = { at ->
                            val columnWidth = size.width / days.size
                            val index = (at.x / columnWidth).toInt().coerceIn(0, days.lastIndex)
                            val day = days[index]
                            val layout = perDay[day] ?: return@detectTapGestures
                            val minute = window.first + at.y / pxPerMinute
                            val fraction = (at.x - index * columnWidth) / columnWidth
                            val onCard = layout.items.any { item ->
                                minute >= item.startMinute && minute < item.endMinute &&
                                    fraction >= item.laneStart && fraction < item.laneStart + item.laneWidth
                            }
                            if (!onCard) latestLongPress?.invoke(day, slotStartMinute(at.y, window.first, pxPerMinute))
                        })
                    }
                },
            )
            .drawBehind {
                val width = size.width
                val firstLineMinute = ((window.first + 59) / 60) * 60
                var minute = firstLineMinute
                while (minute <= window.last) {
                    val y = (minute - window.first) * pxPerMinute
                    val effectiveAlpha = if ((minute / 60) % 2 != 0) oddGridAlpha else 1f
                    if (effectiveAlpha > 0f) {
                        drawLine(
                            color = gridColor.copy(alpha = gridColor.alpha * effectiveAlpha),
                            strokeWidth = 1f,
                            start = Offset(0f, y),
                            end = Offset(width, y),
                        )
                    }
                    minute += 60
                }
                if (today in days) {
                    val nm = now.toLocalTime().let { it.hour * 60 + it.minute }
                    if (nm in window) {
                        drawNowIndicator(nm, window.first, pxPerMinute, nowColor)
                    }
                }
            },
        content = {
            days.forEachIndexed { idx, day ->
                val layout = perDay[day] ?: return@forEachIndexed
                layout.items.forEach { item ->
                    EventCard(
                        event = item.event,
                        onClick = { onEventClick(item.event) },
                        modifier = Modifier.layoutId(
                            WeekEventTag(idx, item.startMinute, item.endMinute, item.laneStart, item.laneWidth),
                        ),
                    )
                }
            }
        },
    ) { measurables, constraints ->
        val totalWidth = constraints.maxWidth
        val columnWidth = totalWidth / days.size
        val height = ((window.last - window.first) * pxPerMinute).toInt()

        data class Positioned(val placeable: androidx.compose.ui.layout.Placeable, val x: Int, val y: Int)
        val positioned = mutableListOf<Positioned>()

        measurables.forEach { m ->
            when (val tag = m.layoutId) {
                is WeekEventTag -> {
                    val cardWidth = (columnWidth * tag.fracWidth).toInt() - 2
                    val cardHeight = ((tag.endMin - tag.startMin) * pxPerMinute).toInt() - 2
                    val p = m.measure(
                        Constraints.fixed(
                            width = cardWidth.coerceAtLeast(6),
                            height = cardHeight.coerceAtLeast(8),
                        ),
                    )
                    val x = tag.dayIndex * columnWidth + (columnWidth * tag.fracStart).toInt() + 1
                    val y = ((tag.startMin - window.first) * pxPerMinute).toInt() + 1
                    positioned += Positioned(p, x, y)
                }
            }
        }

        layout(totalWidth, height) {
            positioned.forEach { it.placeable.place(it.x, it.y) }
        }
    }
}

private data class WeekEventTag(
    val dayIndex: Int,
    val startMin: Int,
    val endMin: Int,
    val fracStart: Float,
    val fracWidth: Float,
)
