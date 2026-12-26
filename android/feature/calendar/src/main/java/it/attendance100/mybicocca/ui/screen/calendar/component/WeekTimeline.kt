package it.attendance100.mybicocca.ui.screen.calendar.component

import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.layoutId
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.ui.screen.calendar.ext.rememberCurrentTime
import it.attendance100.mybicocca.ui.screen.calendar.ext.visibleWeekDays
import it.attendance100.mybicocca.ui.screen.calendar.state.WEEK_STACK_INSET
import it.attendance100.mybicocca.ui.screen.calendar.state.WEEK_STACK_LEAD_INSET
import it.attendance100.mybicocca.ui.screen.calendar.state.layoutDay
import java.time.LocalDate

/**
 * Event-card layer of the week timeline: one custom layout hosts seven day columns, each
 * event card framed from its minute range and lane fractions scaled into its day's
 * column width. The vertical window is [window], shared with the hour gutter and pre-fitted
 * to every loaded event, so all seven columns sit on one scale and nothing lands outside the
 * drawn area; hourly grid lines draw behind with odd hours fading at low zoom, and the now
 * indicator appears when the visible week contains today.
 *
 * A cluster of overlapping events whose lanes would be narrower than 46dp is stacked instead, as
 * on the web ([StackColumnContent]): each card drawn over the ones before it, nudged down so a
 * 24dp strip of every card under it stays in sight. A stack only grows downwards: where the next
 * card cannot go lower, that place becomes a "+N" as wide as the stack, and every remaining event
 * goes in the pile's list ([EventListModal]), which any card of that stack opens too; its "Apri
 * giorno" action reports [onOpenDay]. Closing the list hands focus back to whatever opened it.
 */
@Composable
fun WeekEventsLayer(
    weekStart: LocalDate,
    eventsByDay: Map<LocalDate, List<CalendarEvent>>,
    onEventClick: (CalendarEvent) -> Unit,
    modifier: Modifier = Modifier,
    minuteHeight: Dp = TimelineMinuteHeightDefault,
    window: IntRange = TimelineWindowStart..TimelineWindowEnd,
    onOpenDay: (LocalDate) -> Unit = {},
) {
    val scheme = MaterialTheme.colorScheme
    val days = remember(weekStart) { visibleWeekDays(weekStart) }
    val now by rememberCurrentTime()
    val today = now.toLocalDate()
    val localDensity = LocalDensity.current
    val pxPerMinute = with(localDensity) { minuteHeight.toPx() }
    val perDay = remember(days, eventsByDay, window) {
        days.map { layoutDay(eventsByDay[it].orEmpty(), window) }
    }
    val gridColor = scheme.outline.copy(alpha = 0.5f)
    val nowColor = scheme.primary
    val oddGridAlpha = oddHourAlphaFor(minuteHeight)
    val listState = rememberStackListState()

    BoxWithConstraints(
        modifier = modifier
            .fillMaxWidth()
            .height(timelineHeightFor(minuteHeight, window)),
    ) {
        val columnWidthPx = constraints.maxWidth / days.size
        val columnWidth = with(localDensity) { columnWidthPx.toDp() }.value.toDouble()
        val minuteDp = minuteHeight.value.toDouble()
        val plans = remember(perDay, columnWidth, minuteDp, window) {
            days.mapIndexed { idx, day -> stackPlan(day, perDay[idx], window.first, minuteDp, columnWidth) }
        }
        val drawn = remember(plans) { plans.flatMap { it.drawnKeys() }.toSet() }
        val focusTarget = listState.focusTarget(drawn)

        Layout(
            modifier = Modifier
                .fillMaxWidth()
                .height(timelineHeightFor(minuteHeight, window))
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
                plans.forEachIndexed { idx, plan ->
                    StackColumnContent(
                        plan = plan,
                        column = idx,
                        columnWidth = columnWidth,
                        leadInset = WEEK_STACK_LEAD_INSET,
                        inset = WEEK_STACK_INSET,
                        state = listState,
                        focusTarget = focusTarget,
                        onEventClick = onEventClick,
                        lastColumn = idx == plans.lastIndex,
                    ) { item, focus ->
                        EventCard(
                            event = item.event,
                            onClick = { onEventClick(item.event) },
                            modifier = Modifier
                                .layoutId(WeekEventTag(idx, item.startMinute, item.endMinute, item.laneStart, item.laneWidth))
                                .then(focus),
                        )
                    }
                }
            },
        ) { measurables, constraints ->
            val totalWidth = constraints.maxWidth
            val columnPx = totalWidth / days.size
            val height = ((window.last - window.first) * pxPerMinute).toInt()

            val positioned = measurables.mapNotNull { m ->
                when (val tag = m.layoutId) {
                    is WeekEventTag -> {
                        val cardWidth = (columnPx * tag.fracWidth).toInt() - 2
                        val cardHeight = ((tag.endMin - tag.startMin) * pxPerMinute).toInt() - 2
                        val p = m.measure(
                            Constraints.fixed(
                                width = cardWidth.coerceAtLeast(6),
                                height = cardHeight.coerceAtLeast(8),
                            ),
                        )
                        val x = tag.dayIndex * columnPx + (columnPx * tag.fracStart).toInt() + 1
                        val y = ((tag.startMin - window.first) * pxPerMinute).toInt() + 1
                        PositionedItem(p, x, y, 0f)
                    }

                    is StackTag -> measureStacked(m, tag, columnPx)
                    is ColumnAnchorTag -> measureColumnAnchor(m, tag, columnPx, height)
                    else -> null
                }
            }

            layout(totalWidth, height) {
                positioned.forEach { it.placeable.place(it.x, it.y, it.zIndex) }
            }
        }

        StackListHost(
            state = listState,
            eventsByDay = eventsByDay,
            focusTarget = focusTarget,
            onOpenDay = onOpenDay,
        )
    }
}

private data class WeekEventTag(
    val dayIndex: Int,
    val startMin: Int,
    val endMin: Int,
    val fracStart: Float,
    val fracWidth: Float,
)
