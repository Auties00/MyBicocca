package it.attendance100.mybicocca.ui.screen.calendar.state

import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.isAllDay
import it.attendance100.mybicocca.ui.screen.calendar.ext.minuteOfDay

const val TIMELINE_WINDOW_START_MINUTE = 8 * 60
const val TIMELINE_WINDOW_END_MINUTE = 22 * 60

/**
 * Minimum placement height of a timeline block, in minutes: anything shorter renders too
 * small to read or tap. Point events (deadlines) and very short slots are padded up to
 * this for placement only — the card still shows the real times.
 */
private const val MIN_BLOCK_MINUTES = 24

/**
 * Arranges one day's timed events into lanes for a timeline column; all-day events are left
 * out, the all-day strip above the timeline shows them.
 *
 * Events are sorted in layout order ([LayoutOrder]: padded start, padded end, then title and id
 * so equal slots land the same way whatever order the data arrived in, as on the web) and
 * assigned greedily to the first lane free at their start minute (each lane tracks the highest
 * end minute placed on it). Overlapping events are
 * then grouped into clusters with a union-find pass — the start-sorted order lets overlap
 * detection stop at the first event starting after the current one ends — and every
 * member of a cluster receives an equal fraction of the column width, so a pair shares
 * halves while an isolated event spans the full column. The week view stacks a cluster whose
 * lanes would be too narrow instead, from these same placements ([stackBoxes]).
 *
 * The vertical window starts from [window] — exact minutes, `first` the top and `last` the
 * bottom of the grid; the 08:00–22:00 default covers lessons — and grows, snapped to whole
 * hours, to whatever the day actually holds: deadlines sit at 23:59 and appointments can
 * fall outside the default span. Callers sharing one hour gutter across several days pass
 * the pre-fitted [timelineWindowFor] window so every column agrees on the scale.
 */
fun layoutDay(
    events: List<CalendarEvent>,
    window: IntRange = TIMELINE_WINDOW_START_MINUTE..TIMELINE_WINDOW_END_MINUTE,
): DayLayout {
    val events = events.filterNot { it.isAllDay }
    if (events.isEmpty()) {
        return DayLayout(emptyList(), maxLane = 0, startMinute = window.first, endMinute = window.last)
    }

    val sorted = events
        .map { it to it.minuteRange() }
        .sortedWith(LayoutOrder)

    val windowStart = minOf(window.first, sorted.minOf { it.second.first } / 60 * 60)
    val windowEnd = maxOf(window.last, ((sorted.maxOf { it.second.second } + 59) / 60 * 60).coerceAtMost(24 * 60))

    val laneEndMinute = IntArray(events.size) { Int.MIN_VALUE }
    val placements = ArrayList<LaneInfo>(events.size)
    var maxLaneUsed = -1

    for ((event, range) in sorted) {
        val (start, end) = range
        var picked = -1
        for (i in 0..maxLaneUsed + 1) {
            if (i > laneEndMinute.lastIndex) break
            if (laneEndMinute[i] <= start) {
                picked = i
                break
            }
        }
        if (picked == -1) {
            picked = maxLaneUsed + 1
        }
        if (picked > maxLaneUsed) maxLaneUsed = picked
        laneEndMinute[picked] = end
        placements += LaneInfo(event, start, end, picked)
    }

    val parent = IntArray(placements.size) { it }
    fun find(i: Int): Int {
        var x = i
        while (parent[x] != x) {
            parent[x] = parent[parent[x]]
            x = parent[x]
        }
        return x
    }
    fun union(a: Int, b: Int) {
        val ra = find(a); val rb = find(b)
        if (ra != rb) parent[ra] = rb
    }
    for (i in placements.indices) {
        for (j in (i + 1) until placements.size) {
            if (placements[j].startMin >= placements[i].endMin) break
            union(i, j)
        }
    }

    val clusterMaxLane = HashMap<Int, Int>()
    val clusterId = HashMap<Int, Int>()
    var nextClusterId = 0
    placements.forEachIndexed { idx, info ->
        val root = find(idx)
        val current = clusterMaxLane[root] ?: -1
        clusterMaxLane[root] = maxOf(current, info.lane)
        if (root !in clusterId) {
            clusterId[root] = nextClusterId++
        }
    }

    val items = placements.mapIndexed { idx, info ->
        val root = find(idx)
        val lanesInCluster = (clusterMaxLane[root] ?: info.lane) + 1
        val width = 1f / lanesInCluster
        LaidOutEvent(
            event = info.event,
            laneStart = info.lane * width,
            laneWidth = width,
            lane = info.lane,
            cluster = clusterId.getValue(root),
            startMinute = info.startMin,
            endMinute = info.endMin,
        )
    }

    return DayLayout(
        items = items,
        maxLane = maxLaneUsed.coerceAtLeast(0),
        startMinute = windowStart,
        endMinute = windowEnd,
    )
}

/**
 * Shared vertical window for every timeline surface currently on screen: the default
 * 08:00–22:00 span grown, snapped to whole hours, to cover every loaded event. Day pages
 * sit side by side in a pager and share one hour gutter, so the window must not vary per
 * day — it is computed once over everything loaded, which can extend the span for days far
 * from the visible one; a stable frame is worth the occasional extra hour of grid. Bounds
 * are exact minutes: `first` is the top of the grid, `last` the bottom. All-day events take no
 * hours and leave it alone.
 */
fun timelineWindowFor(eventsByDay: Collection<List<CalendarEvent>>): IntRange {
    var start = TIMELINE_WINDOW_START_MINUTE
    var end = TIMELINE_WINDOW_END_MINUTE
    eventsByDay.forEach { events ->
        events.forEach { event ->
            if (event.isAllDay) return@forEach
            val (eventStart, eventEnd) = event.minuteRange()
            if (eventStart < start) start = eventStart / 60 * 60
            if (eventEnd > end) end = ((eventEnd + 59) / 60 * 60).coerceAtMost(24 * 60)
        }
    }
    return start..end
}

/**
 * Layout order of a day's timed events, shared with the web's `layoutDay`: padded start, then
 * padded end, then title and finally id, both by UTF-16 code units ([String.compareTo], never the
 * locale's collation), so both apps stack and list equal slots identically.
 */
private val LayoutOrder: Comparator<Pair<CalendarEvent, Pair<Int, Int>>> =
    compareBy<Pair<CalendarEvent, Pair<Int, Int>>>({ it.second.first }, { it.second.second })
        .thenBy { it.first.title }
        .thenBy { it.first.id.value }

private data class LaneInfo(
    val event: CalendarEvent,
    val startMin: Int,
    val endMin: Int,
    val lane: Int,
)

/**
 * Placement minutes for the event, padded to [MIN_BLOCK_MINUTES]. A block whose padded
 * end hits midnight (a 23:59 deadline) grows backwards from the end, preserving the
 * minimum readable height.
 */
private fun CalendarEvent.minuteRange(): Pair<Int, Int> {
    val s0 = start.minuteOfDay()
    val e = end.minuteOfDay()
        .coerceAtLeast(s0 + MIN_BLOCK_MINUTES)
        .coerceAtMost(24 * 60)
    val s = minOf(s0, e - MIN_BLOCK_MINUTES).coerceAtLeast(0)
    return s to e
}
