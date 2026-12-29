package it.attendance100.mybicocca.ui.screen.calendar.state

import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.ui.screen.calendar.ext.minuteOfDay
import kotlin.math.roundToInt

/*
 * The week view's stacked overlaps and their "+N", ported from the web's `layout.ts`
 * (`cardBox`, `stackBoxes`, `stackOverflow`, `spanOf`) and `Timeline.svelte` (`frame()`) so
 * both apps draw the same stacks: the web's CSS px are dp here, one for one.
 * Geometry is computed in doubles, as JavaScript does, so the thresholds below fall the same way.
 */

/**
 * The least of a stacked card left in sight, the least height of a stacked card and the height of
 * a "+N" in its own place: the smallest target to tap (dp).
 */
const val STACK_REVEAL = 24.0

/** A stacked card's small step to the right: its lane's, so a stack reads as one (dp). */
const val STACK_STEP = 6.0

/** A cluster whose lanes would be narrower than this (dp) is stacked instead of laned. */
const val STACK_LANE_MIN_WIDTH = 46.0

/** The least width a stacked card keeps past its step, however deep its lane (dp). */
const val STACK_ROOM_RESERVE = 34.0

/** Gap between a week column's leading edge and a stacked card's lead, clear of the divider (dp). */
const val WEEK_STACK_LEAD_INSET = 4.0

/** Gap between a stacked card and a week column's trailing edge (dp). */
const val WEEK_STACK_INSET = 1.0

/** The day view's insets for stacked cards: the same its laned cards keep (dp). */
const val DAY_STACK_LEAD_INSET = 8.0
const val DAY_STACK_INSET = 2.0

/**
 * Where a card is drawn in its day column, in dp from the top of the timeline window.
 *
 * @property indent a "+N" in the place of the card it hides: that card's step right, where it
 * differs from its own lane's.
 * @property hidden stacked only: not drawn, for want of room; the "+N" of [countedIn] counts it.
 * @property more stacked only: drawn as "+N" in place of the card, for it and the `more - 1`
 * cards it counts.
 * @property countedIn hidden only: the index of the card whose "+N" counts this one.
 * @property took a "+N" only: the card whose place it took, which it counts.
 * @property cluster [stackBoxes] only: the cluster of overlapping cards it belongs to, numbered
 * down the day ([clustersOf]).
 */
data class StackBox(
    val top: Double,
    val height: Double,
    val indent: Double? = null,
    val hidden: Boolean = false,
    val more: Int? = null,
    val countedIn: Int? = null,
    val took: Int? = null,
    val cluster: Int = 0,
)

/** A card's box from its padded minutes: a dp's gap above it and below it. */
fun cardBox(startMinute: Int, endMinute: Int, origin: Int, minuteDp: Double): StackBox =
    StackBox(
        top = (startMinute - origin) * minuteDp + 1,
        height = maxOf(8.0, (endMinute - startMinute) * minuteDp - 2),
    )

/**
 * Whether [item]'s cluster is stacked rather than laned in a day column [columnWidth] dp wide:
 * only when its lanes would be narrower than [STACK_LANE_MIN_WIDTH]. Every card of a cluster
 * shares one lane width, so a cluster is stacked or laned as a whole. The same rule in the week
 * and the day view, whose one wide column stacks only from many more lanes.
 */
fun isStacked(item: LaidOutEvent, columnWidth: Double): Boolean {
    // The lane share in double precision, as the web computes it, so a column right at the
    // threshold falls the same way on both apps (a float third rounds up).
    val lanes = (1f / item.laneWidth).roundToInt()
    return lanes > 1 && columnWidth > 0 && columnWidth * (1.0 / lanes) < STACK_LANE_MIN_WIDTH
}

/**
 * The cluster of each of [layoutDay]'s placements, numbered down the day: a card opens a new one
 * where it starts as late as everything before it has ended. The same clusters [layoutDay] sizes
 * its lanes by, so each is drawn laned or stacked as a whole.
 */
fun clustersOf(items: List<LaidOutEvent>): List<Int> {
    var cluster = -1
    var end = Int.MIN_VALUE
    return items.map { placed ->
        if (placed.startMinute >= end) cluster++
        end = maxOf(end, placed.endMinute)
        cluster
    }
}

/**
 * The boxes of one day's cards where a column too narrow for lanes stacks them instead, each drawn
 * over the ones before it ([layoutDay]'s order). Every card starts at least [STACK_REVEAL] below
 * the top of each earlier card it overlaps, as that one ended up, so both labels stay readable and
 * what shows of the covered card is still a whole target to tap. Measured from where the earlier
 * cards were put, not from their start: two cards nudged down would otherwise leave a third,
 * starting a little later, all but covering the second. A card is nudged down by shortening it, its
 * end staying where its time ends.
 *
 * A stack only grows downwards, never sideways into slivers. The first card that cannot go lower
 * and keep [STACK_REVEAL] of its own time becomes the stack's "+N" ([StackBox.more]): in the next
 * place down when the stack's span has room for it, else in the place of the last card it covers
 * ([StackBox.took]), which it then counts too. A later card is counted in it when it overlaps the
 * "+N" or the card it took (not merely another card it counts, so a chain of events is not pulled
 * in one by one), or would be drawn across it: its list ([stackOverflow]) holds the rest of the pile.
 *
 * Clusters ([clustersOf]) are independent: nothing here looks across a cluster's edge, and no box
 * runs into the next cluster down the day. Boxes are worked out for every cluster; only the
 * stacked ones use them, a laned cluster keeping its own frames and drawing no "+N".
 */
fun stackBoxes(
    items: List<LaidOutEvent>,
    origin: Int,
    minuteDp: Double,
): List<StackBox> {
    val clusters = clustersOf(items)
    val boxes = ArrayList<StackBox>(items.size)
    // The "+N"s so far, latest first.
    val pluses = ArrayList<Int>()
    fun step(index: Int): Double = items[index].lane * STACK_STEP
    fun meets(a: LaidOutEvent, b: LaidOutEvent): Boolean =
        a.startMinute < b.endMinute && b.startMinute < a.endMinute
    fun crosses(box: StackBox, top: Double, bottom: Double): Boolean =
        box.top < bottom && top < box.top + box.height
    // What a "+N" stands on: its own card, and the one whose place it took.
    fun anchors(plus: Int): List<Int> = listOfNotNull(plus, boxes[plus].took)

    items.forEachIndexed { index, placed ->
        val cluster = clusters[index]
        val box = cardBox(placed.startMinute, placed.endMinute, origin, minuteDp).copy(cluster = cluster)
        val bottom = box.top + box.height
        val mine = pluses.filter { clusters[it] == cluster }
        fun count(plus: Int) {
            boxes[plus] = boxes[plus].copy(more = (boxes[plus].more ?: 1) + 1)
            boxes += box.copy(hidden = true, countedIn = plus)
        }
        fun across(top: Double, height: Double): Int? =
            mine.firstOrNull { crosses(boxes[it], top, top + height) }

        // A full stack's later cards are its "+N"'s.
        val stack = mine.firstOrNull { plus -> anchors(plus).any { meets(items[it], placed) } }
        if (stack != null) {
            count(stack)
            return@forEachIndexed
        }
        // The drawn cards before this one that it overlaps, in layout order.
        val covered = boxes.indices.filter { before -> !boxes[before].hidden && meets(items[before], placed) }
        var floor = box.top
        for (before in covered) floor = maxOf(floor, boxes[before].top + STACK_REVEAL)
        if (floor == box.top || floor + STACK_REVEAL <= bottom) {
            val height = if (floor == box.top) maxOf(STACK_REVEAL, box.height) else bottom - floor
            val over = across(floor, height)
            if (over != null) count(over) else boxes += StackBox(floor, height, cluster = cluster)
            return@forEachIndexed
        }
        // It can go no lower: the stack stops here, at a "+N".
        val spanBottom = maxOf(bottom, covered.maxOf { boxes[it].top + boxes[it].height })
        val last = covered.last()
        val own = floor + STACK_REVEAL <= spanBottom
        var plus = if (own) {
            StackBox(top = floor, height = STACK_REVEAL, more = 1, cluster = cluster)
        } else {
            StackBox(top = boxes[last].top, height = boxes[last].height, more = 2, took = last, cluster = cluster)
        }
        val over = across(plus.top, plus.height)
        if (over != null) {
            count(over)
            return@forEachIndexed
        }
        if (!own) {
            val lead = boxes[last].indent ?: step(last)
            if (lead != step(index)) plus = plus.copy(indent = lead)
            boxes[last] = boxes[last].copy(hidden = true, countedIn = index)
        }
        boxes += plus
        pluses.add(0, index)
    }
    // No box runs into the next cluster down the day.
    items.indices.forEach { index ->
        val next = (index + 1 until items.size).firstOrNull { clusters[it] == clusters[index] + 1 } ?: return@forEach
        val limit = cardBox(items[next].startMinute, items[next].endMinute, origin, minuteDp).top
        val box = boxes[index]
        if (box.top + box.height > limit) boxes[index] = box.copy(height = maxOf(8.0, limit - box.top))
    }
    return boxes
}

/**
 * How much of each stacked card stays in sight: down to the first card or "+N" of its cluster drawn
 * over it (later, and from lower down), else all of it. A card left only a strip shows just its
 * first line.
 */
fun shownHeights(boxes: List<StackBox>): List<Double> = boxes.mapIndexed { index, box ->
    var shown = box.height
    for (over in boxes.subList(index + 1, boxes.size)) {
        if (over.cluster != box.cluster || over.hidden) continue
        if (over.top < box.top || over.top >= box.top + box.height) continue
        shown = minOf(shown, over.top - box.top)
    }
    shown
}

/**
 * What a "+N" stands for.
 *
 * @property counted the "+N" card itself and the hidden cards it counts, in layout order.
 * @property listed what its list shows: those and every other card of the day that overlaps one
 * of them, drawn or not, in layout order — the whole pile under the "+N".
 */
data class StackOverflow(val counted: List<Int>, val listed: List<Int>)

/** The cards behind the "+N" drawn at [plus] (see [StackOverflow]). */
fun stackOverflow(items: List<LaidOutEvent>, boxes: List<StackBox>, plus: Int): StackOverflow {
    val counted = items.indices.filter { it == plus || boxes[it].countedIn == plus }
    val listed = items.indices.filter { index ->
        index in counted || counted.any { other ->
            items[index].startMinute < items[other].endMinute && items[other].startMinute < items[index].endMinute
        }
    }
    return StackOverflow(counted, listed)
}

/**
 * For each card, the "+N" whose list it is in ([stackOverflow]'s `listed`), the latest where it is
 * in more than one: pressing any card of a stack that shows a "+N" opens that list. [shows] tells
 * which "+N"s are drawn at all (a laned cluster draws none).
 */
fun stackGroups(
    items: List<LaidOutEvent>,
    boxes: List<StackBox>,
    shows: (Int) -> Boolean = { true },
): List<Int?> {
    val groups = MutableList<Int?>(items.size) { null }
    boxes.forEachIndexed { plus, box ->
        if (box.more == null || box.hidden || !shows(plus)) return@forEachIndexed
        for (index in stackOverflow(items, boxes, plus).listed) groups[index] = plus
    }
    return groups
}

/**
 * The real time [events] cover, in minutes of the day: the earliest start to the latest end, not
 * the padded blocks — a 23:59 deadline is 23:59, not 23:36–24:00. Null for no events.
 */
fun spanOf(events: List<CalendarEvent>): IntRange? {
    if (events.isEmpty()) return null
    return events.minOf { it.start.minuteOfDay() }..events.maxOf { it.end.minuteOfDay() }
}

/** Horizontal frame of a stacked card or "+N" in its day column, in dp. */
data class StackFrame(val left: Double, val width: Double)

/**
 * Where a stacked card (or the "+N" drawn in its place) sits across a day column [columnWidth]
 * dp wide: its lane's step or its [StackBox.indent], never past the column's room, after the
 * column's lead inset; it runs to the column's end. The week view's insets by default; the day
 * view passes [DAY_STACK_LEAD_INSET] and [DAY_STACK_INSET].
 */
fun stackFrame(
    item: LaidOutEvent,
    box: StackBox,
    columnWidth: Double,
    leadInset: Double = WEEK_STACK_LEAD_INSET,
    inset: Double = WEEK_STACK_INSET,
): StackFrame {
    val stepOffset = minOf(box.indent ?: (item.lane * STACK_STEP), maxOf(0.0, columnWidth - STACK_ROOM_RESERVE))
    val left = leadInset + stepOffset
    return StackFrame(left = left, width = maxOf(6.0, columnWidth - left - inset))
}
