package it.attendance100.mybicocca.ui.screen.calendar.state

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.EventStatus
import it.attendance100.mybicocca.ui.screen.calendar.component.clockTime
import it.attendance100.mybicocca.ui.screen.calendar.component.longDayLabel
import org.junit.Test
import java.time.LocalDate
import java.time.LocalTime
import java.util.Locale

/**
 * The week view's lanes, stacks and "+N", on the same inputs as the web's `layout.test.ts`
 * (`layoutDay`, `stackBoxes`, `stackOverflow`, `spanOf`): both apps must draw and list the same
 * piles. Minutes are written as on the web, `at(9, 30)`; px there are dp here.
 */
class StackLayoutTest {

    private val day = LocalDate.of(2025, 11, 3)

    private fun at(hour: Int, minute: Int = 0) = hour * 60 + minute

    private fun time(minute: Int): LocalTime =
        if (minute >= 24 * 60) LocalTime.MAX else LocalTime.of(minute / 60, minute % 60)

    /** The web's `span(start, end, id)`: no title, so equal slots fall back to the id. */
    private fun span(start: Int, end: Int, id: String = "$start-$end", title: String = "") = CalendarEvent.Lesson(
        id = CalendarEventId(id),
        scope = CalendarScope.External("f1"),
        date = day,
        start = time(start),
        end = time(end),
        title = title,
        shortLabel = null,
        location = null,
        status = EventStatus.CONFIRMED,
        notes = null,
        activityCode = null,
        subjectCode = null,
        teachers = emptyList(),
        cfu = null,
    )

    private fun place(vararg events: CalendarEvent) = layoutDay(events.toList()).items

    private fun List<LaidOutEvent>.ids() = map { it.event.id.value }

    // layoutDay

    @Test
    fun `a lone event spans the whole column`() {
        val (placed) = place(span(at(9), at(11)))
        assertThat(placed.lane).isEqualTo(0)
        assertThat(placed.laneStart).isEqualTo(0f)
        assertThat(placed.laneWidth).isEqualTo(1f)
    }

    @Test
    fun `two overlapping events split the column in halves`() {
        val placed = place(span(at(10), at(12), "b"), span(at(9), at(11), "a"))
        assertThat(placed.map { listOf(it.event.id.value, it.lane, it.laneStart, it.laneWidth) })
            .containsExactly(listOf("a", 0, 0f, 0.5f), listOf("b", 1, 0.5f, 0.5f)).inOrder()
    }

    @Test
    fun `a free lane is reused and each cluster is sized on its own`() {
        val byId = place(
            span(at(9), at(10), "a"),
            span(at(9, 30), at(11), "b"),
            span(at(10), at(11), "c"),
            span(at(14), at(15), "d"),
        ).associateBy { it.event.id.value }
        assertThat(byId.getValue("a").lane to byId.getValue("a").laneWidth).isEqualTo(0 to 0.5f)
        assertThat(byId.getValue("b").lane to byId.getValue("b").laneWidth).isEqualTo(1 to 0.5f)
        assertThat(byId.getValue("c").lane to byId.getValue("c").laneStart).isEqualTo(0 to 0f)
        assertThat(byId.getValue("d").lane to byId.getValue("d").laneWidth).isEqualTo(0 to 1f)
    }

    @Test
    fun `back-to-back events do not overlap`() {
        val placed = place(span(at(8, 30), at(10, 30)), span(at(10, 30), at(12, 30)))
        assertThat(placed.map { it.laneWidth }).containsExactly(1f, 1f)
    }

    @Test
    fun `a chain of three overlapping events keeps a narrow lane`() {
        val placed = place(
            span(at(9), at(12), "long"),
            span(at(9), at(10), "first"),
            span(at(10), at(11), "second"),
            span(at(10, 30), at(11, 30), "third"),
        )
        val byId = placed.associateBy { it.event.id.value }
        assertThat(byId.getValue("long").lane).isEqualTo(1)
        assertThat(byId.getValue("third").lane).isEqualTo(2)
        assertThat(placed.all { it.laneWidth == 1f / 3 }).isTrue()
    }

    @Test
    fun `events with the same times go by title, then id, whatever order they came in`() {
        val placed = place(
            span(at(9), at(10), "2", title = "b"),
            span(at(9), at(10), "9", title = "a"),
            span(at(9), at(10), "1", title = "b"),
        )
        assertThat(placed.ids()).containsExactly("9", "1", "2").inOrder()
        // Code units, not the locale's collation: "Z" before "a".
        val cased = place(span(at(9), at(10), "x", title = "a"), span(at(9), at(10), "y", title = "Z"))
        assertThat(cased.ids()).containsExactly("y", "x").inOrder()
    }

    @Test
    fun `padded deadlines sit among lessons`() {
        val placed = place(span(at(9), at(9), "due"), span(at(9, 10), at(10), "lesson"))
        assertThat(placed.map { listOf(it.event.id.value, it.startMinute, it.endMinute, it.laneWidth) })
            .containsExactly(listOf("due", at(9), at(9, 24), 0.5f), listOf("lesson", at(9, 10), at(10), 0.5f))
            .inOrder()
    }

    // stackBoxes

    @Test
    fun `each card leaves 24dp of the ones nudged over it`() {
        val placed = place(span(at(9), at(11), "a"), span(at(9), at(11), "b"), span(at(9, 30), at(11), "c"))
        val boxes = stackBoxes(placed, at(9), 1.0)
        // c starts 30dp down, but b was nudged to 25: from its start c would leave 6dp of b.
        assertThat(boxes.map { it.top }).containsExactly(1.0, 25.0, 49.0).inOrder()
        // Shortened from the top: its end stays where 11:00 is.
        assertThat(boxes[2].top + boxes[2].height).isEqualTo(1.0 + 120 - 2)
    }

    @Test
    fun `cards that already leave enough, or do not overlap, stay in place`() {
        val placed = place(span(at(9), at(11), "a"), span(at(10), at(11), "b"), span(at(11), at(12), "c"))
        val boxes = stackBoxes(placed, at(9), 1.0)
        assertThat(boxes.map { it.top }).containsExactly(1.0, 61.0, 121.0).inOrder()
        assertThat(boxes.any { it.indent != null }).isFalse()
    }

    @Test
    fun `a stack stops at a +N in the next place down, never stepping sideways`() {
        val placed = place(
            span(at(8, 30), at(12), "long"),
            *(0 until 4).map { span(at(9), at(10), "copy $it") }.toTypedArray(),
            span(at(10), at(10, 30), "under"),
            span(at(10, 30), at(11), "after"),
        )
        val boxes = stackBoxes(placed, at(8), 1.0)
        assertThat(placed.ids())
            .containsExactly("long", "copy 0", "copy 1", "copy 2", "copy 3", "under", "after").inOrder()
        // copy 2 at 109 would keep 10dp of its hour: the "+N" takes that place, 24dp tall.
        assertThat(boxes.map { if (it.hidden) null else listOf(it.top, it.height) }).containsExactly(
            listOf(31.0, 208.0),
            listOf(61.0, 58.0),
            listOf(85.0, 34.0),
            listOf(109.0, 24.0),
            null,
            null,
            listOf(151.0, 28.0),
        ).inOrder()
        // copy 3 overlaps what it counts; "under" would be drawn across it.
        assertThat(boxes.map { it.more }).containsExactly(null, null, null, 3, null, null, null).inOrder()
        assertThat(boxes.map { it.countedIn }).containsExactly(null, null, null, null, 3, 3, null).inOrder()
        assertThat(boxes.any { it.indent != null }).isFalse()
        // What each keeps in sight: down to the next one drawn over it, the "+N" included.
        assertThat(shownHeights(boxes).filterIndexed { index, _ -> !boxes[index].hidden })
            .containsExactly(30.0, 24.0, 24.0, 24.0, 28.0).inOrder()
    }

    @Test
    fun `the +N takes the last card's place where the stack has no room below`() {
        val placed = layoutDay((0 until 6).map { span(at(8, 30), at(10, 30), "copy $it") }).items
        val boxes = stackBoxes(placed, at(8), 1.0)
        // Four fit down the two hours; the fifth has no 24dp left, nor room under the stack.
        assertThat(boxes.map { if (it.hidden) null else listOf(it.top, it.height) }).containsExactly(
            listOf(31.0, 118.0),
            listOf(55.0, 94.0),
            listOf(79.0, 70.0),
            null,
            listOf(103.0, 46.0),
            null,
        ).inOrder()
        assertThat(boxes.map { it.more }).containsExactly(null, null, null, null, 3, null).inOrder()
        assertThat(boxes.map { it.countedIn }).containsExactly(null, null, null, 4, null, 4).inOrder()
        // Drawn with copy 3's step (lane 3), not its own lane 4's.
        assertThat(boxes[4].indent).isEqualTo(18.0)
    }

    @Test
    fun `a stack too short for two cards shows as its +N alone`() {
        // At 0.2dp a minute two hours are 22dp: the second card has nowhere to go.
        val placed = place(
            span(at(8, 30), at(10, 30), "a"),
            span(at(8, 30), at(10, 30), "b"),
            span(at(9), at(10, 30), "c"),
            span(at(10, 30), at(12, 30), "d"),
        )
        val boxes = stackBoxes(placed, at(8), 0.2)
        assertThat(boxes.map { it.hidden }).containsExactly(true, false, true, false).inOrder()
        assertThat(listOf(boxes[1].top, boxes[1].height, boxes[1].more)).containsExactly(7.0, 24.0, 3).inOrder()
        // The next stack starts where this one's time ends, under the "+N".
        assertThat(listOf(boxes[3].top, boxes[3].height)).containsExactly(31.0, 24.0).inOrder()
    }

    @Test
    fun `a laned cluster and the stacked one after it do not share a +N`() {
        // A 150dp week column: A1, A2 laned at 75dp each, then B1-B4 stacked at 37.5dp.
        val placed = place(
            span(at(9), at(9, 30), "A1"),
            span(at(9), at(9, 30), "A2"),
            span(at(9, 30), at(10, 30), "B1"),
            span(at(9, 30), at(10, 30), "B2"),
            span(at(9, 30), at(10, 30), "B3"),
            span(at(9, 30), at(10, 30), "B4"),
        )
        val stacked = placed.map { isStacked(it, 150.0) }
        assertThat(stacked).containsExactly(false, false, true, true, true, true).inOrder()
        val boxes = stackBoxes(placed, at(8), 0.55)
        assertThat(clustersOf(placed)).containsExactly(0, 0, 1, 1, 1, 1).inOrder()
        // B2's "+4" holds exactly B1-B4; A1 and A2 count in nothing that is drawn.
        assertThat(boxes[3].more).isEqualTo(4)
        assertThat(stackOverflow(placed, boxes, 3).counted.map { placed[it].event.id.value })
            .containsExactly("B1", "B2", "B3", "B4").inOrder()
        assertThat(stackGroups(placed, boxes) { stacked[it] }).containsExactly(null, null, 3, 3, 3, 3).inOrder()
    }

    @Test
    fun `a stacked cluster keeps to itself and stops at the laned one after it`() {
        val placed = place(
            span(at(9), at(9, 30), "a1"),
            span(at(9), at(9, 30), "a2"),
            span(at(9), at(9, 30), "a3"),
            span(at(9), at(9, 30), "a4"),
            span(at(9, 30), at(10, 30), "b1"),
            span(at(9, 30), at(10, 30), "b2"),
        )
        val stacked = placed.map { isStacked(it, 150.0) }
        assertThat(stacked).containsExactly(true, true, true, true, false, false).inOrder()
        val boxes = stackBoxes(placed, at(8), 0.55)
        assertThat(boxes[1].more).isEqualTo(4)
        assertThat(stackOverflow(placed, boxes, 1).listed.map { placed[it].event.id.value })
            .containsExactly("a1", "a2", "a3", "a4").inOrder()
        assertThat(stackGroups(placed, boxes) { stacked[it] }).containsExactly(1, 1, 1, 1, null, null).inOrder()
        // The "+N" (34-58) is cut where b1 starts (50.5).
        assertThat(boxes[1].top).isWithin(1e-9).of(34.0)
        assertThat(boxes[1].height).isWithin(1e-9).of(16.5)
    }

    @Test
    fun `a +N counts what overlaps it or the card it took, not a chain of what it counts`() {
        val placed = place(
            *(1..5).map { span(at(9), at(10), "p$it") }.toTypedArray(),
            span(at(9, 50), at(11), "c1"),
            span(at(10, 50), at(12), "c2"),
            span(at(11, 50), at(13), "c3"),
            span(at(12, 50), at(14), "c4"),
            span(at(13, 50), at(15), "c5"),
        )
        val boxes = stackBoxes(placed, at(8), 1.0)
        val plus = boxes.indexOfFirst { it.more != null && !it.hidden }
        assertThat(stackOverflow(placed, boxes, plus).counted.map { placed[it].event.id.value })
            .containsExactly("p2", "p3", "p4", "p5", "c1").inOrder()
        // c2 overlaps only the hidden c1: it and the rest are drawn at their own times.
        assertThat(placed.indices.filter { !boxes[it].hidden }.map { placed[it].event.id.value })
            .containsExactly("p1", "p3", "c2", "c3", "c4", "c5").inOrder()
    }

    // stackOverflow, spanOf

    @Test
    fun `a +N lists the whole pile under it, the cards it counts and the ones still in sight`() {
        val placed = layoutDay(
            (0 until 5).map { span(at(8, 30), at(10, 30), "copy $it") } +
                span(at(10), at(11), "later") +
                span(at(11), at(12), "apart"),
        ).items
        val boxes = stackBoxes(placed, at(8), 1.0)
        val plus = boxes.indexOfFirst { it.more != null }
        assertThat(plus).isEqualTo(4)
        // In copy 3's place, it counts copy 3, itself, and "later", which overlaps them.
        assertThat(boxes[plus].more).isEqualTo(3)
        val (counted, listed) = stackOverflow(placed, boxes, plus)
        assertThat(counted.map { placed[it].event.id.value })
            .containsExactly("copy 3", "copy 4", "later").inOrder()
        // The first three copies are still drawn, but they are of the pile; "apart" starts as it ends.
        assertThat(listed.map { placed[it].event.id.value })
            .containsExactly("copy 0", "copy 1", "copy 2", "copy 3", "copy 4", "later").inOrder()
        assertThat(spanOf(listed.map { placed[it].event })).isEqualTo(at(8, 30)..at(11))
        assertThat(boxes[6].hidden).isFalse()
    }

    @Test
    fun `every card of a stack with a +N opens its list, and no other`() {
        val placed = layoutDay(
            (0 until 5).map { span(at(8, 30), at(10, 30), "copy $it") } +
                span(at(10), at(11), "later") +
                span(at(11), at(12), "apart") +
                span(at(14), at(15), "alone a") +
                span(at(14), at(15), "alone b"),
        ).items
        val boxes = stackBoxes(placed, at(8), 1.0)
        assertThat(stackGroups(placed, boxes)).containsExactly(4, 4, 4, 4, 4, 4, null, null, null).inOrder()
        // A cluster drawn in lanes shows no "+N": its cards open their events.
        assertThat(stackGroups(placed, boxes) { false }.all { it == null }).isTrue()
    }

    @Test
    fun `a deadline is measured by its own minute, not its padded block`() {
        assertThat(spanOf(listOf(span(at(23, 59), at(23, 59))))).isEqualTo(at(23, 59)..at(23, 59))
    }

    // Week geometry (Timeline.svelte's frame())

    @Test
    fun `a cluster stacks only where its lanes would be narrower than 46dp`() {
        val (a, b) = place(span(at(9), at(11), "a"), span(at(9), at(11), "b"))
        assertThat(isStacked(a, 91.0)).isTrue()
        assertThat(isStacked(b, 92.0)).isFalse()
        assertThat(isStacked(a, 0.0)).isFalse()
        val (lone) = place(span(at(9), at(11)))
        assertThat(isStacked(lone, 20.0)).isFalse()
        // Thirds in double precision, as on the web: a hair under 138dp stacks (a float third would not).
        val (third) = place(span(at(9), at(11), "x"), span(at(9), at(11), "y"), span(at(9), at(11), "z"))
        assertThat(isStacked(third, 137.9999999)).isTrue()
        assertThat(isStacked(third, 138.0)).isFalse()
    }

    @Test
    fun `the day view frames its stacks with its own insets`() {
        val (a) = place(span(at(9), at(11), "a"), span(at(9), at(11), "b"))
        val frame = stackFrame(a, StackBox(top = 1.0, height = 24.0), 344.0, DAY_STACK_LEAD_INSET, DAY_STACK_INSET)
        assertThat(frame).isEqualTo(StackFrame(left = 8.0, width = 334.0))
        // At 344dp it stacks from 8 lanes (43dp each), not from 7 (49dp).
        val eight = layoutDay((0 until 8).map { span(at(9), at(11), "e$it") }).items
        val seven = layoutDay((0 until 7).map { span(at(9), at(11), "s$it") }).items
        assertThat(isStacked(eight[0], 344.0)).isTrue()
        assertThat(isStacked(seven[0], 344.0)).isFalse()
    }

    @Test
    fun `a stacked card or +N spans the column from its step to the end`() {
        val (a) = place(span(at(9), at(11), "a"), span(at(9), at(11), "b"))
        assertThat(stackFrame(a, StackBox(top = 1.0, height = 24.0), 50.0)).isEqualTo(StackFrame(left = 4.0, width = 45.0))
        // The six copies' "+N", in copy 3's place with its 18dp step: 22dp in, the rest of the column wide.
        val copies = layoutDay((0 until 6).map { span(at(8, 30), at(10, 30), "copy $it") }).items
        val boxes = stackBoxes(copies, at(8), 1.0)
        assertThat(stackFrame(copies[4], boxes[4], 60.0)).isEqualTo(StackFrame(left = 22.0, width = 37.0))
        // A deep lane's step never leaves less than 34dp: lane 4 in a 50dp column starts at 4 + 16.
        assertThat(stackFrame(copies[4], StackBox(top = 1.0, height = 24.0), 50.0))
            .isEqualTo(StackFrame(left = 20.0, width = 29.0))
    }

    @Test
    fun `the list's date and times read as on the web`() {
        assertThat(longDayLabel(LocalDate.of(2026, 10, 26), Locale.ITALIAN)).isEqualTo("Lunedì 26 ottobre")
        assertThat(longDayLabel(LocalDate.of(2026, 10, 26), Locale.ENGLISH)).isEqualTo("Monday 26 October")
        assertThat(clockTime(at(10))).isEqualTo("10:00")
        assertThat(clockTime(24 * 60)).isEqualTo("00:00")
    }
}
