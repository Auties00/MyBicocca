import { describe, expect, it } from 'vitest';
import {
	cardDensity,
	cardWidth,
	layoutDay,
	oddHourAlpha,
	openingMinute,
	paddedRange,
	pinchScroll,
	shownHeights,
	spanOf,
	STACK_STEP,
	stackBoxes,
	stackGroups,
	stackOverflow,
	stackPiles,
	timelineWindow
} from './layout.ts';

const at = (hour: number, minute = 0) => hour * 60 + minute;
const span = (start: number, end: number, id = `${start}-${end}`) => ({ id, start, end });

describe('paddedRange', () => {
	it('keeps blocks of at least 24 minutes as they are', () => {
		expect(paddedRange(span(at(9), at(11)))).toEqual({ start: at(9), end: at(11) });
	});

	it('pads a point in time to 24 minutes', () => {
		expect(paddedRange(span(at(14), at(14)))).toEqual({ start: at(14), end: at(14, 24) });
	});

	it('grows a 23:59 deadline backwards from midnight', () => {
		expect(paddedRange(span(at(23, 59), at(23, 59)))).toEqual({
			start: at(23, 36),
			end: 24 * 60
		});
	});
});

describe('timelineWindow', () => {
	it('defaults to 08:00–22:00', () => {
		expect(timelineWindow([])).toEqual({ start: at(8), end: at(22) });
		expect(timelineWindow([span(at(9), at(18))])).toEqual({ start: at(8), end: at(22) });
	});

	it('grows to whole hours around early and late events', () => {
		expect(timelineWindow([span(at(7, 30), at(9)), span(at(21, 40), at(22, 10))])).toEqual({
			start: at(7),
			end: at(23)
		});
	});

	it('reaches midnight for a 23:59 deadline', () => {
		expect(timelineWindow([span(at(23, 59), at(23, 59))]).end).toBe(24 * 60);
	});
});

describe('layoutDay', () => {
	it('gives a lone event the whole column', () => {
		const [placed] = layoutDay([span(at(9), at(11))]);
		expect(placed).toMatchObject({ lane: 0, x: 0, width: 1 });
	});

	it('splits two overlapping events in halves', () => {
		const placed = layoutDay([span(at(10), at(12), 'b'), span(at(9), at(11), 'a')]);
		expect(placed.map((p) => [p.item.id, p.lane, p.x, p.width])).toEqual([
			['a', 0, 0, 0.5],
			['b', 1, 0.5, 0.5]
		]);
	});

	it('reuses a lane once it is free and sizes each cluster on its own', () => {
		const placed = layoutDay([
			span(at(9), at(10), 'a'),
			span(at(9, 30), at(11), 'b'),
			span(at(10), at(11), 'c'),
			span(at(14), at(15), 'd')
		]);
		const byId = Object.fromEntries(placed.map((p) => [p.item.id, p]));
		expect(byId.a).toMatchObject({ lane: 0, width: 0.5 });
		expect(byId.b).toMatchObject({ lane: 1, width: 0.5 });
		expect(byId.c).toMatchObject({ lane: 0, x: 0, width: 0.5 });
		expect(byId.d).toMatchObject({ lane: 0, width: 1 });
	});

	it('treats back-to-back events as not overlapping', () => {
		const placed = layoutDay([span(at(8, 30), at(10, 30)), span(at(10, 30), at(12, 30))]);
		expect(placed.map((p) => p.width)).toEqual([1, 1]);
	});

	it('keeps a narrow lane for a chain of three overlapping events', () => {
		const placed = layoutDay([
			span(at(9), at(12), 'long'),
			span(at(9), at(10), 'first'),
			span(at(10), at(11), 'second'),
			span(at(10, 30), at(11, 30), 'third')
		]);
		const byId = Object.fromEntries(placed.map((p) => [p.item.id, p]));
		expect(byId.long.lane).toBe(1);
		expect(byId.third.lane).toBe(2);
		expect(placed.every((p) => p.width === 1 / 3)).toBe(true);
	});

	it('orders events with the same times by title, then id, whatever order they came in', () => {
		const titled = (id: string, title: string) => ({ ...span(at(9), at(10), id), title });
		const placed = layoutDay([titled('2', 'b'), titled('9', 'a'), titled('1', 'b')]);
		expect(placed.map((p) => p.item.id)).toEqual(['9', '1', '2']);
		/* Code units, not the locale's collation: "Z" before "a". */
		const cased = layoutDay([titled('x', 'a'), titled('y', 'Z')]);
		expect(cased.map((p) => p.item.id)).toEqual(['y', 'x']);
	});

	it('places padded deadlines among lessons', () => {
		const placed = layoutDay([span(at(9), at(9), 'due'), span(at(9, 10), at(10), 'lesson')]);
		expect(placed.map((p) => [p.item.id, p.start, p.end, p.width])).toEqual([
			['due', at(9), at(9, 24), 0.5],
			['lesson', at(9, 10), at(10), 0.5]
		]);
	});
});

describe('stackBoxes', () => {
	it('leaves 24 px of each card below the ones nudged over it', () => {
		const placed = layoutDay([
			span(at(9), at(11), 'a'),
			span(at(9), at(11), 'b'),
			span(at(9, 30), at(11), 'c')
		]);
		const boxes = stackBoxes(placed, at(9), 1);
		/* c starts 30 px down, but b was nudged to 25: from its start c would leave 6 px of b. */
		expect(boxes.map((box) => box.top)).toEqual([1, 25, 49]);
		/* Shortened from the top: its end stays where 11:00 is. */
		expect(boxes[2].top + boxes[2].height).toBe(1 + 120 - 2);
	});

	it('keeps cards in place that already leave enough, or do not overlap', () => {
		const placed = layoutDay([
			span(at(9), at(11), 'a'),
			span(at(10), at(11), 'b'),
			span(at(11), at(12), 'c')
		]);
		expect(stackBoxes(placed, at(9), 1).map((box) => box.top)).toEqual([1, 61, 121]);
		expect(stackBoxes(placed, at(9), 1).some((box) => box.indent !== undefined)).toBe(false);
	});

	it('stops a stack at a "+N" in the next place down, never stepping sideways', () => {
		const placed = layoutDay([
			span(at(8, 30), at(12), 'long'),
			...Array.from({ length: 4 }, (_, index) => span(at(9), at(10), `copy ${index}`)),
			span(at(10), at(10, 30), 'under'),
			span(at(10, 30), at(11), 'after')
		]);
		const boxes = stackBoxes(placed, at(8), 1);
		expect(placed.map((p) => p.item.id)).toEqual([
			'long',
			'copy 0',
			'copy 1',
			'copy 2',
			'copy 3',
			'under',
			'after'
		]);
		/* copy 2 at 109 would keep 10 px of its hour: the "+N" takes that place, 24 px tall. */
		expect(boxes.map((box) => (box.hidden ? null : [box.top, box.height]))).toEqual([
			[31, 208],
			[61, 58],
			[85, 34],
			[109, 24],
			null,
			null,
			[151, 28]
		]);
		/* copy 3 overlaps what it counts; "under" would be drawn across it. */
		expect(boxes.map((box) => box.more)).toEqual([
			undefined,
			undefined,
			undefined,
			3,
			undefined,
			undefined,
			undefined
		]);
		expect(boxes.map((box) => box.countedIn)).toEqual([
			undefined,
			undefined,
			undefined,
			undefined,
			3,
			3,
			undefined
		]);
		expect(boxes.some((box) => box.indent !== undefined)).toBe(false);
		/* What each keeps in sight: down to the next one drawn over it, the "+N" included. */
		expect(shownHeights(boxes).filter((_, index) => !boxes[index].hidden)).toEqual([
			30, 24, 24, 24, 28
		]);
	});

	it('puts the "+N" in the last card\u2019s place where the stack has no room below', () => {
		const placed = layoutDay(
			Array.from({ length: 6 }, (_, index) => span(at(8, 30), at(10, 30), `copy ${index}`))
		);
		const boxes = stackBoxes(placed, at(8), 1);
		/* Four fit down the two hours; the fifth has no 24 px left, nor room under the stack. */
		expect(boxes.map((box) => (box.hidden ? null : [box.top, box.height]))).toEqual([
			[31, 118],
			[55, 94],
			[79, 70],
			null,
			[103, 46],
			null
		]);
		expect(boxes.map((box) => box.more)).toEqual([
			undefined,
			undefined,
			undefined,
			undefined,
			3,
			undefined
		]);
		expect(boxes.map((box) => box.countedIn)).toEqual([
			undefined,
			undefined,
			undefined,
			4,
			undefined,
			4
		]);
		/* Drawn where copy 3 was: its lane's step, not copy 4's. */
		expect(boxes[4].indent).toBe(3 * STACK_STEP);
	});

	it('shows a stack too short for two cards as its "+N" alone', () => {
		/* At 0.2 px a minute two hours are 22 px: the second card has nowhere to go. */
		const placed = layoutDay([
			span(at(8, 30), at(10, 30), 'a'),
			span(at(8, 30), at(10, 30), 'b'),
			span(at(9), at(10, 30), 'c'),
			span(at(10, 30), at(12, 30), 'd')
		]);
		const boxes = stackBoxes(placed, at(8), 0.2);
		expect(boxes.map((box) => box.hidden === true)).toEqual([true, false, true, false]);
		expect(boxes[1]).toMatchObject({ top: 7, height: 24, more: 3 });
		/* The next stack starts where this one's time ends, under the "+N". */
		expect(boxes[3]).toMatchObject({ top: 31, height: 24 });
	});
});

describe('stackBoxes, cluster by cluster (review cases)', () => {
	const titled = (id: string, start: number, end: number) => ({
		...span(start, end, id),
		title: id
	});
	/* A 1280 px week column at the least zoom: two lanes are drawn side by side, four are stacked. */
	const W = 150;
	const zoom = 0.55;
	const piles = (placed: ReturnType<typeof layoutDay>) => {
		const boxes = stackBoxes(placed, at(8), zoom);
		const stacked = (index: number) => placed[index].width < 1 && W * placed[index].width < 46;
		const ids = (indices: number[]) => indices.map((index) => placed[index].item.id);
		const { piles, groups } = stackPiles(placed, boxes, stacked);
		return {
			boxes,
			groups: groups.map((group) => (group === undefined ? null : placed[group].item.id)),
			lists: [...piles].map(([plus, pile]) => [
				placed[plus].item.id,
				boxes[plus].more,
				ids(pile.listed)
			])
		};
	};

	it('keeps a laned pair out of the stack that follows it', () => {
		const { groups, lists } = piles(
			layoutDay([
				titled('A1', at(9), at(9, 30)),
				titled('A2', at(9), at(9, 30)),
				...['B1', 'B2', 'B3', 'B4'].map((id) => titled(id, at(9, 30), at(10, 30)))
			])
		);
		expect(lists).toEqual([['B2', 4, ['B1', 'B2', 'B3', 'B4']]]);
		expect(groups).toEqual([null, null, 'B2', 'B2', 'B2', 'B2']);
	});

	it('keeps a laned pair that follows a stack out of its "+N", and the "+N" off them', () => {
		const { boxes, groups, lists } = piles(
			layoutDay([
				...['a1', 'a2', 'a3', 'a4'].map((id) => titled(id, at(9), at(9, 30))),
				titled('b1', at(9, 30), at(10, 30)),
				titled('b2', at(9, 30), at(10, 30))
			])
		);
		expect(lists).toEqual([['a2', 4, ['a1', 'a2', 'a3', 'a4']]]);
		expect(groups).toEqual(['a2', 'a2', 'a2', 'a2', null, null]);
		/* Its 24 px would reach 58: it stops where b1 starts. */
		expect(boxes[1].top + boxes[1].height).toBeCloseTo(50.5);
	});

	it('does not pull a chain of events into a "+N" through the cards it hides', () => {
		const placed = layoutDay([
			...['p1', 'p2', 'p3', 'p4', 'p5'].map((id) => titled(id, at(9), at(10))),
			titled('c1', at(9, 50), at(11)),
			titled('c2', at(10, 50), at(12)),
			titled('c3', at(11, 50), at(13)),
			titled('c4', at(12, 50), at(14)),
			titled('c5', at(13, 50), at(15))
		]);
		const boxes = stackBoxes(placed, at(8), 1);
		const ids = (indices: number[]) => indices.map((index) => placed[index].item.id);
		const plus = boxes.findIndex((box) => box.more !== undefined && !box.hidden);
		const { counted, listed } = stackOverflow(placed, boxes, plus);
		expect(ids(counted)).toEqual(['p2', 'p3', 'p4', 'p5', 'c1']);
		expect(ids(listed)).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'c1']);
		/* c2 overlaps only c1, which the "+N" hides: it and the rest are drawn at their times. */
		expect(
			ids(placed.map((_, index) => index).filter((index) => !boxes[index].hidden && index > plus))
		).toEqual(['c2', 'c3', 'c4', 'c5']);
		expect(boxes[6].top).toBe(at(10, 50) - at(8) + 1);
	});
});

describe('stackOverflow', () => {
	it('lists the whole pile under a "+N": the cards it counts and the ones still in sight', () => {
		const placed = layoutDay([
			...Array.from({ length: 5 }, (_, index) => span(at(8, 30), at(10, 30), `copy ${index}`)),
			span(at(10), at(11), 'later'),
			span(at(11), at(12), 'apart')
		]);
		const boxes = stackBoxes(placed, at(8), 1);
		const plus = boxes.findIndex((box) => box.more !== undefined);
		expect(plus).toBe(4);
		/* In copy 3's place, it counts copy 3, itself, and "later", which overlaps them. */
		expect(boxes[plus].more).toBe(3);
		const { counted, listed } = stackOverflow(placed, boxes, plus);
		const ids = (indices: number[]) => indices.map((index) => placed[index].item.id);
		expect(ids(counted)).toEqual(['copy 3', 'copy 4', 'later']);
		/* The first three copies are still drawn, but they are of the pile; "apart" starts as it ends. */
		expect(ids(listed)).toEqual(['copy 0', 'copy 1', 'copy 2', 'copy 3', 'copy 4', 'later']);
		expect(spanOf(listed.map((index) => placed[index].item))).toEqual({
			start: at(8, 30),
			end: at(11)
		});
		expect(boxes[6].hidden).toBeUndefined();
	});

	it('makes every card of a stack with a "+N" open its list, and no other', () => {
		const placed = layoutDay([
			...Array.from({ length: 5 }, (_, index) => span(at(8, 30), at(10, 30), `copy ${index}`)),
			span(at(10), at(11), 'later'),
			span(at(11), at(12), 'apart'),
			span(at(14), at(15), 'alone a'),
			span(at(14), at(15), 'alone b')
		]);
		const boxes = stackBoxes(placed, at(8), 1);
		expect(stackGroups(placed, boxes)).toEqual([4, 4, 4, 4, 4, 4, undefined, undefined, undefined]);
		/* A cluster drawn in lanes shows no "+N": its cards open their events. */
		expect(stackGroups(placed, boxes, () => false).every((group) => group === undefined)).toBe(
			true
		);
	});

	it('measures a deadline by its own minute, not its padded block', () => {
		expect(spanOf([span(at(23, 59), at(23, 59))])).toEqual({ start: at(23, 59), end: at(23, 59) });
	});
});

describe('oddHourAlpha', () => {
	it('hides odd hours on a dense grid and shows them on a roomy one', () => {
		expect(oddHourAlpha(0.55)).toBe(0);
		expect(oddHourAlpha(1)).toBe(1);
		expect(oddHourAlpha(0.725)).toBeCloseTo(0.5);
	});
});

describe('cardDensity', () => {
	/* "Algoritmi" at 14 px, "10:30–12:30" at 11 px, spaced and not, "ASD" and "10:30" at 11 px. */
	const text = {
		word: 66,
		range: 64,
		rangeSmall: 60,
		label: 22,
		start: 29,
		timeAndTitle: 37.9,
		timeAndTitleLow: 32.6,
		timeAndTitleFull: 39.5,
		labelAndStart: 36.6
	};

	it('picks dot and mini by height first', () => {
		expect(cardDensity(200, 10, text)).toBe('dot');
		expect(cardDensity(200, 20, text)).toBe('mini');
		expect(cardDensity(200, 27, text)).toBe('mini');
	});

	it('is a dot where the line’s own padding would make it wider than its day', () => {
		expect(cardDensity(12.7, 24, text)).toBe('mini');
		expect(cardDensity(6, 24, text)).toBe('dot');
	});

	it('prints the title where its longest word and the time range fit whole', () => {
		expect(cardDensity(200, 38, text)).toBe('compact');
		expect(cardDensity(200, 118, text)).toBe('full');
		expect(cardDensity(89, 118, text)).toBe('full');
	});

	it('says all its height has room for while its column has not been measured', () => {
		expect(cardWidth(334, 1, 10)).toBe(324);
		expect(cardWidth(40, 0.25, 10)).toBe(6);
		const unknown = cardWidth(0, 0.5, 10);
		expect(cardDensity(unknown, 118, text)).toBe('full');
		expect(cardDensity(unknown, 38, text)).toBe('compact');
		expect(cardDensity(unknown, 20, text)).toBe('mini');
	});

	it('sets the title smaller where only the smaller type fits', () => {
		const long = { ...text, word: 105 };
		expect(cardDensity(120, 118, long)).toBe('tight');
		expect(cardDensity(120, 38, long)).toBe('compact');
		expect(cardDensity(128, 118, long)).toBe('full');
	});

	it('falls back to the short label and start time where a word would be cut', () => {
		expect(cardDensity(66, 118, text)).toBe('icon');
		expect(cardDensity(66, 37, text)).toBe('icon');
		expect(cardDensity(77, 118, text)).toBe('icon');
		expect(cardDensity(75, 118, { ...text, word: 66, range: 64 })).toBe('icon');
	});

	it("keeps Android's 50 px floor for titles", () => {
		expect(cardDensity(48, 120, { ...text, word: 20, rangeSmall: 24 })).toBe('icon');
	});

	it('drops the time, then the label, as a lane narrows', () => {
		expect(cardDensity(37, 120, text)).toBe('icon');
		expect(cardDensity(36, 120, text)).toBe('label');
		expect(cardDensity(30, 120, text)).toBe('label');
		expect(cardDensity(29, 120, text)).toBe('dot');
	});

	it('sets the time and the title closer where the card is low for them, then prints one line', () => {
		expect(cardDensity(200, 37, text)).toBe('low');
		expect(cardDensity(200, 32, text)).toBe('mini');
		const twice = { ...text, timeAndTitle: 65.2, timeAndTitleLow: 57.8, timeAndTitleFull: 72 };
		expect(cardDensity(200, 72, twice)).toBe('full');
		expect(cardDensity(200, 71, twice)).toBe('tight');
		expect(cardDensity(200, 64, twice)).toBe('low');
		expect(cardDensity(200, 57, twice)).toBe('mini');
		expect(cardDensity(66, 36, text)).toBe('label');
	});
});

describe('pinchScroll', () => {
	it('keeps the focal point still and stays in bounds', () => {
		expect(pinchScroll(100, 200, 2, 10_000)).toBe(400);
		expect(pinchScroll(0, 50, 0.5, 10_000)).toBe(0);
		expect(pinchScroll(900, 100, 2, 1_000)).toBe(1_000);
	});
});

describe('openingMinute', () => {
	const window = { start: at(8), end: at(24) };
	const week = [span(at(8, 30), at(10, 30)), span(at(11, 30), at(13, 30)), span(at(16), at(18))];
	const today = (now: number, events: ReturnType<typeof span>[] = week) => ({ now, events });

	it('opens an hour before now while today has more to come', () => {
		expect(openingMinute({ window, events: week, today: today(at(12)), visible: at(4) })).toBe(
			at(11)
		);
		expect(openingMinute({ window, events: week, today: today(at(12, 20)), visible: at(4) })).toBe(
			at(11)
		);
	});

	it('opens at the start of what is under way when that is earlier', () => {
		const events = [span(at(13), at(17))];
		const opening = { window, events, today: today(at(14), events), visible: at(4) };
		expect(openingMinute(opening)).toBe(at(12, 50));
	});

	it('keeps now on screen under a long block', () => {
		const events = [span(at(9), at(22))];
		const opening = { window, events, today: today(at(21), events), visible: at(4) };
		expect(openingMinute(opening)).toBe(at(18));
	});

	it("ignores other days' blocks when anchoring on now", () => {
		const mine = [span(at(20), at(22, 30))];
		const events = [...mine, span(at(9), at(13, 30)), span(at(10, 30), at(12, 30))];
		const opening = { window, events, today: today(at(21), mine), visible: at(5) };
		expect(openingMinute(opening)).toBe(at(19));
	});

	it('lands a cut on a whole hour', () => {
		const mine = [span(at(16), at(18))];
		const events = [...mine, span(at(15, 30), at(17, 30))];
		const opening = { window, events, today: today(at(17, 10), mine), visible: at(6) };
		expect(openingMinute(opening)).toBe(at(15));
	});

	it('takes the next hour when the one before would push now off screen', () => {
		const mine = [span(at(9), at(22))];
		const events = [...mine, span(at(17), at(19))];
		const opening = { window, events, today: today(at(21, 40), mine), visible: at(4, 30) };
		expect(openingMinute(opening)).toBe(at(18));
	});

	it('never opens after now, however little of the day shows', () => {
		const mine = [span(at(9, 30), at(12)), span(at(16), at(18))];
		const opening = { window, events: [...mine, span(at(8, 30), at(10, 30))] };
		/* 10:00 would push now off the end of 35 minutes, and 11:00 is after it. */
		expect(openingMinute({ ...opening, today: today(at(10, 15), mine), visible: 35 })).toBe(
			at(10, 5)
		);
		for (let now = at(8); now < at(18); now += 5) {
			for (const visible of [-20, 0, 10, 30, 45, 60, 90, 240]) {
				const opened = openingMinute({ ...opening, today: today(now, mine), visible });
				expect(opened).toBeLessThanOrEqual(now);
				expect(opened + Math.max(visible, 30)).toBeGreaterThanOrEqual(now);
			}
		}
	});

	it('opens before the first event when today is over or not on screen', () => {
		const done = [span(at(9), at(11)), span(at(14), at(15))];
		expect(
			openingMinute({ window, events: done, today: today(at(18), done), visible: at(3) })
		).toBe(at(8, 30));
		expect(openingMinute({ window, events: done, today: null, visible: at(3) })).toBe(at(8, 30));
	});

	it('moves up so the screen ends with the last block, not empty hours', () => {
		const late = [span(at(14), at(16)), span(at(19), at(21))];
		expect(openingMinute({ window, events: late, today: null, visible: at(6) })).toBe(at(13, 30));
		expect(openingMinute({ window, events: late, today: null, visible: at(9) })).toBe(at(12, 30));
	});

	it('lets a 23:59 deadline wait below the fold', () => {
		const events = [...week, span(at(23, 59), at(23, 59))];
		expect(openingMinute({ window, events, today: null, visible: at(8) })).toBe(at(8));
	});

	it('stays inside the window', () => {
		expect(openingMinute({ window, events: week, today: today(at(9)), visible: at(6) })).toBe(
			at(8)
		);
		expect(openingMinute({ window, events: [], today: today(at(23), []), visible: at(6) })).toBe(
			at(18)
		);
		expect(openingMinute({ window, events: [], today: null, visible: at(20) })).toBe(at(8));
	});
});
