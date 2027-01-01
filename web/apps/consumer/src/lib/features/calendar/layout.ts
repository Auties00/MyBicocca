/**
 * The timeline engine shared by the day and week views, ported from Android's `EventLayout.kt`
 * so both apps place events identically.
 */

/** The default window, 08:00–22:00, in minutes from midnight. */
const WINDOW_START = 8 * 60;
const WINDOW_END = 22 * 60;
const DAY_END = 24 * 60;

/** Anything shorter is padded to this for placement (a 23:59 deadline stays readable). */
const MIN_BLOCK = 24;

export const ZOOM_MIN = 0.55;
export const ZOOM_MAX = 1.5;

export interface TimeSpan {
	start: number;
	end: number;
	/** Shown in the row above the timeline: the engine leaves it out. */
	allDay?: boolean;
}

function timed<T extends TimeSpan>(spans: Iterable<T>): T[] {
	return [...spans].filter((span) => !span.allDay);
}

/**
 * The minutes an event occupies on the grid: at least {@link MIN_BLOCK}, never past midnight. A
 * block that would spill past midnight grows backwards instead (23:59 becomes 23:36–24:00).
 */
export function paddedRange(span: TimeSpan): TimeSpan {
	const end = Math.min(DAY_END, Math.max(span.end, span.start + MIN_BLOCK));
	return { start: Math.max(0, Math.min(span.start, end - MIN_BLOCK)), end };
}

/**
 * The vertical window every day shares, so they all agree on one scale: 08:00–22:00 grown, in
 * whole hours, to cover every event given.
 */
export function timelineWindow(events: Iterable<TimeSpan>): TimeSpan {
	let start = WINDOW_START;
	let end = WINDOW_END;
	for (const event of timed(events)) {
		const range = paddedRange(event);
		if (range.start < start) start = Math.floor(range.start / 60) * 60;
		if (range.end > end) end = Math.min(DAY_END, Math.ceil(range.end / 60) * 60);
	}
	return { start, end };
}

export interface Placement<T> {
	item: T;
	/** Padded minutes. */
	start: number;
	end: number;
	lane: number;
	/** Left edge and width as fractions of the day column. */
	x: number;
	width: number;
}

/** Code-unit order, as Kotlin's `String.compareTo`: the same on both apps, whatever the locale. */
function byCodeUnits(a = '', b = ''): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Places one day's events in lanes: each, in start order, takes the first lane free at its
 * start; every event of a cluster of overlapping events then gets an equal share of the column,
 * so a pair splits it in halves while a lone event spans it whole. Events that start and end
 * together go by title, then id, so Android, whose data may arrive in another order, agrees.
 */
export function layoutDay<T extends TimeSpan & { id?: string; title?: string }>(
	events: readonly T[]
): Placement<T>[] {
	const items = timed(events)
		.map((item) => ({ item, ...paddedRange(item), lane: 0 }))
		.sort(
			(a, b) =>
				a.start - b.start ||
				a.end - b.end ||
				byCodeUnits(a.item.title, b.item.title) ||
				byCodeUnits(a.item.id, b.item.id)
		);

	const laneEnd: number[] = [];
	let maxLane = -1;
	for (const placed of items) {
		let lane = 0;
		while (lane <= maxLane && laneEnd[lane] > placed.start) lane++;
		laneEnd[lane] = placed.end;
		placed.lane = lane;
		maxLane = Math.max(maxLane, lane);
	}

	const parent = items.map((_, index) => index);
	const find = (index: number): number => {
		while (parent[index] !== index) {
			parent[index] = parent[parent[index]];
			index = parent[index];
		}
		return index;
	};
	for (let i = 0; i < items.length; i++) {
		for (let j = i + 1; j < items.length; j++) {
			if (items[j].start >= items[i].end) break;
			const a = find(i);
			const b = find(j);
			if (a !== b) parent[a] = b;
		}
	}

	const clusterLanes = new Map<number, number>();
	items.forEach((placed, index) => {
		const root = find(index);
		clusterLanes.set(root, Math.max(clusterLanes.get(root) ?? 0, placed.lane));
	});

	return items.map((placed, index) => {
		const width = 1 / ((clusterLanes.get(find(index)) ?? placed.lane) + 1);
		return { ...placed, x: placed.lane * width, width };
	});
}

/** The least of a stacked card left in sight, and its least height: the smallest target to tap. */
const STACK_REVEAL = 24;

/** A stacked card's small step to the right: its lane's, so a stack reads as one. */
export const STACK_STEP = 6;

/** Where a card is drawn in its day column, in px from the top of the window. */
export interface CardBox {
	top: number;
	height: number;
	/** A "+N" in the place of the card it hides: that card's step right, over its own lane's. */
	indent?: number;
	/** Stacked only: not drawn, for want of room; the "+N" of `countedIn` counts it. */
	hidden?: boolean;
	/** Stacked only: drawn as "+N" in place of the card, for it and the `more - 1` it counts. */
	more?: number;
	/** Hidden only: the index of the card whose "+N" counts this one. */
	countedIn?: number;
	/** A "+N" only: the card whose place it took, which it counts. */
	took?: number;
	/** `stackBoxes` only: the cluster of overlapping cards it belongs to, numbered down the day. */
	cluster?: number;
}

/** A card's box from its padded minutes: a pixel's gap above it and below it. */
export function cardBox(placed: TimeSpan, origin: number, minutePx: number): CardBox {
	return {
		top: (placed.start - origin) * minutePx + 1,
		height: Math.max(8, (placed.end - placed.start) * minutePx - 2)
	};
}

/**
 * The cluster of each of `layoutDay`'s placements, numbered down the day: a card opens a new one
 * where it starts as late as everything before it has ended. The same clusters `layoutDay` sizes
 * its lanes by, each drawn laned or stacked on its own.
 */
export function clustersOf(placements: readonly TimeSpan[]): number[] {
	let cluster = -1;
	let end = Number.NEGATIVE_INFINITY;
	return placements.map((placed) => {
		if (placed.start >= end) cluster++;
		end = Math.max(end, placed.end);
		return cluster;
	});
}

/**
 * The boxes of one day's cards where a column too narrow for lanes stacks them instead, each drawn
 * over the ones before it (`layoutDay`'s order). Every card starts at least {@link STACK_REVEAL}
 * below the top of each earlier card it overlaps, as that one ended up, so both labels stay
 * readable and what shows of the covered card is still a whole target to tap (WCAG 2.5.8's 24 px).
 * Measured from where the earlier cards were put, not from their start: two cards nudged down
 * would otherwise leave a third, starting a little later, all but covering the second. A card is
 * nudged down by shortening it, its end staying where its time ends.
 *
 * A stack only grows downwards: never sideways into slivers. The first card that cannot go lower
 * and keep {@link STACK_REVEAL} of its own time becomes the stack's "+N" (`more`), in the next place
 * down when the stack's span has room for it, else in the place of the last card it covers, which
 * it then counts too. A later card that overlaps the "+N"'s own card or the one whose place it took,
 * or would be drawn across it, is counted in it as well; one that only overlaps cards it hides lays
 * out as any other, so a chain of events can't pull the rest of the day into one "+N".
 *
 * Each cluster of overlapping cards is laid out on its own, as it is drawn on its own (laned or
 * stacked), and none of its boxes reaches into the next cluster: a short stack's 24 px would
 * otherwise run past its time, under or over the next cluster's cards.
 */
export function stackBoxes(
	placements: readonly (TimeSpan & { lane?: number })[],
	origin: number,
	minutePx: number
): CardBox[] {
	const boxes: CardBox[] = [];
	const clusters = clustersOf(placements);
	/* The "+N"s so far, latest first. */
	const pluses: number[] = [];
	const step = (index: number) => (placements[index].lane ?? 0) * STACK_STEP;
	const meets = (a: TimeSpan, b: TimeSpan) => a.start < b.end && b.start < a.end;
	const crosses = (box: CardBox, top: number, bottom: number) =>
		box.top < bottom && top < box.top + box.height;
	/* What a "+N" stands on: its own card, and the one whose place it took. */
	const anchors = (plus: number) =>
		boxes[plus].took === undefined ? [plus] : [plus, boxes[plus].took];
	placements.forEach((placed, index) => {
		const cluster = clusters[index];
		const box = { ...cardBox(placed, origin, minutePx), cluster };
		const bottom = box.top + box.height;
		const mine = pluses.filter((plus) => clusters[plus] === cluster);
		const count = (plus: number) => {
			boxes[plus].more = (boxes[plus].more ?? 1) + 1;
			boxes.push({ ...box, hidden: true, countedIn: plus });
		};
		/* A full stack's later cards are its "+N"'s. */
		const stack = mine.find((plus) =>
			anchors(plus).some((anchor) => meets(placements[anchor], placed))
		);
		if (stack !== undefined) return count(stack);
		const across = (top: number, height: number) =>
			mine.find((plus) => crosses(boxes[plus], top, top + height));
		const covered = boxes
			.map((_, before) => before)
			.filter((before) => !boxes[before].hidden && meets(placements[before], placed));
		let floor = box.top;
		for (const before of covered) floor = Math.max(floor, boxes[before].top + STACK_REVEAL);
		if (floor === box.top || floor + STACK_REVEAL <= bottom) {
			const height = floor === box.top ? Math.max(STACK_REVEAL, box.height) : bottom - floor;
			const over = across(floor, height);
			if (over !== undefined) return count(over);
			boxes.push({ top: floor, height, cluster });
			return;
		}
		/* It can go no lower: the stack stops here, at a "+N". */
		const spanBottom = Math.max(
			bottom,
			...covered.map((before) => boxes[before].top + boxes[before].height)
		);
		const last = covered[covered.length - 1];
		const own = floor + STACK_REVEAL <= spanBottom;
		const plus: CardBox = own
			? { top: floor, height: STACK_REVEAL, more: 1, cluster }
			: { top: boxes[last].top, height: boxes[last].height, more: 2, took: last, cluster };
		const over = across(plus.top, plus.height);
		if (over !== undefined) return count(over);
		if (!own) {
			const lead = boxes[last].indent ?? step(last);
			if (lead !== step(index)) plus.indent = lead;
			boxes[last] = { ...boxes[last], hidden: true, countedIn: index };
		}
		boxes.push(plus);
		pluses.unshift(index);
	});
	/* No box runs into the next cluster down the day. */
	placements.forEach((_, index) => {
		const next = clusters.indexOf(clusters[index] + 1, index);
		if (next < 0) return;
		const limit = cardBox(placements[next], origin, minutePx).top;
		const box = boxes[index];
		if (box.top + box.height > limit) box.height = Math.max(8, limit - box.top);
	});
	return boxes;
}

/**
 * How much of each stacked card stays in sight: down to the first card or "+N" of its cluster
 * drawn over it (later, and from lower down), else all of it. A card left only a strip shows just
 * its first line.
 */
export function shownHeights(boxes: readonly CardBox[]): number[] {
	return boxes.map((box, index) => {
		let shown = box.height;
		for (const over of boxes.slice(index + 1)) {
			if (over.cluster !== box.cluster || over.hidden) continue;
			if (over.top < box.top || over.top >= box.top + box.height) continue;
			shown = Math.min(shown, over.top - box.top);
		}
		return shown;
	});
}

export interface StackOverflow {
	/** The "+N" card and the hidden cards it counts, in `layoutDay`'s order. */
	counted: number[];
	/** What its list shows: those, and every other card that overlaps the "+N"'s own card or the one whose place it took. */
	listed: number[];
}

/**
 * The cards behind the "+N" drawn for card `index` (see `stackBoxes`): the ones it counts,
 * and the whole pile its list shows, the cards still in sight beside them included, so the list is
 * complete and nobody has to work out which were drawn.
 */
export function stackOverflow(
	placements: readonly TimeSpan[],
	boxes: readonly CardBox[],
	index: number
): StackOverflow {
	const counted = placements
		.map((_, other) => other)
		.filter((other) => other === index || boxes[other]?.countedIn === index);
	const inPile = new Set(counted);
	/* The pile is what the "+N" stands on: its own card and the one whose place it took. */
	const took = boxes[index]?.took;
	const anchors = took === undefined ? [index] : [index, took];
	const overlaps = (a: TimeSpan, b: TimeSpan) => a.start < b.end && b.start < a.end;
	const listed = placements
		.map((_, other) => other)
		.filter(
			(other) =>
				inPile.has(other) || anchors.some((one) => overlaps(placements[one], placements[other]))
		);
	return { counted, listed };
}

/**
 * The lists of the "+N"s drawn (`shows`: a laned cluster draws none), each worked out once, and for
 * each card the "+N" whose list it is in, the latest where it is in more than one: pressing any
 * card of a stack that shows a "+N" opens that list.
 */
export function stackPiles(
	placements: readonly TimeSpan[],
	boxes: readonly CardBox[],
	shows: (index: number) => boolean = () => true
): { piles: Map<number, StackOverflow>; groups: (number | undefined)[] } {
	const piles = new Map<number, StackOverflow>();
	const groups: (number | undefined)[] = placements.map(() => undefined);
	boxes.forEach((box, plus) => {
		if (box.more === undefined || box.hidden || !shows(plus)) return;
		const pile = stackOverflow(placements, boxes, plus);
		piles.set(plus, pile);
		for (const index of pile.listed) groups[index] = plus;
	});
	return { piles, groups };
}

/** `stackPiles`' groups alone. */
export function stackGroups(
	placements: readonly TimeSpan[],
	boxes: readonly CardBox[],
	shows: (index: number) => boolean = () => true
): (number | undefined)[] {
	return stackPiles(placements, boxes, shows).groups;
}

/** From the first start to the last end of `spans`, in their own (not padded) minutes. */
export function spanOf(spans: readonly TimeSpan[]): TimeSpan {
	return {
		start: Math.min(...spans.map((span) => span.start)),
		end: Math.max(...spans.map((span) => span.end))
	};
}

/** Odd hour lines and labels fade out as the grid shrinks: hidden below ~36 px per hour. */
export function oddHourAlpha(minutePx: number): number {
	return Math.min(1, Math.max(0, (minutePx - 0.6) / (0.85 - 0.6)));
}

export type Density = 'dot' | 'mini' | 'label' | 'icon' | 'low' | 'compact' | 'tight' | 'full';

/** The sizes, in CSS px at the card's fonts, of what a card can print. */
export interface CardText {
	/** The title's longest word, at the full card's title font. */
	word: number;
	/** The time range, at the full card's time font. */
	range: number;
	/** The time range, as the smaller cards set it where it is tight: a step narrower. */
	rangeSmall: number;
	/** The short label ("ASD"), at the icon card's font a step narrower. */
	label: number;
	/** The start time, at the icon card's font at its narrowest. */
	start: number;
	/** The height a compact card needs for the time over a line of the title. */
	timeAndTitle: number;
	/** The same with the lines set close, as a low card has them. */
	timeAndTitleLow: number;
	/** The same in the full card's type. */
	timeAndTitleFull: number;
	/** The height an icon card needs for the short label over the start time. */
	labelAndStart: number;
}

/** Horizontal padding of a full card, a tight one, an icon card and a one-line one, accent stripe included. */
export const FULL_PADDING = 23;
export const TIGHT_PADDING = 21;
export const ICON_PADDING = 8;
export const LINE_PADDING = 12;

/** The height from which a card has two lines, where they fit. */
export const TWO_LINES = 28;

/** The smaller title of compact and tight cards against the full card's: 12 px for 14. */
const TITLE_SMALL = 12 / 14;

/**
 * The width, in px, of a card that takes `share` of its column less `insets`. While the column has
 * not been measured (0) nothing is known to be too narrow: the card says all its height has room
 * for, and cuts what sticks out.
 */
export function cardWidth(column: number, share: number, insets: number): number {
	return column > 0 ? Math.max(6, column * share - insets) : Infinity;
}

/**
 * How much a card of this size can say, in CSS pixels. Android's height thresholds; across, a
 * card prints its title only where the title's longest word and the time range fit whole (in
 * smaller type if need be: `tight`), else the short label over the start time, the label alone,
 * or a dot when not even the label fits. Where the text is too large for the height, the time and
 * the title are set closer (`low`), and only then on one line.
 */
export function cardDensity(width: number, height: number, text: CardText): Density {
	if (height < 14) return 'dot';
	// Without room for any of its line it is a dot: the line's padding made it wider than its day, and it lay
	// over the next day's cards (the week in a page zoomed to 300 %, days of 9.6 px).
	if (height < TWO_LINES) return width > LINE_PADDING ? 'mini' : 'dot';
	const tight = width - TIGHT_PADDING;
	if (width >= 50 && text.word * TITLE_SMALL <= tight && text.rangeSmall <= tight) {
		if (height < text.timeAndTitle) return height < text.timeAndTitleLow ? 'mini' : 'low';
		if (height < 40) return 'compact';
		const full = width - FULL_PADDING;
		return text.word <= full && text.range <= full && height >= text.timeAndTitleFull
			? 'full'
			: 'tight';
	}
	const narrow = width - ICON_PADDING;
	if (text.label > narrow) return 'dot';
	return text.start > narrow || height < text.labelAndStart ? 'label' : 'icon';
}

export interface Opening {
	window: TimeSpan;
	/** The events of the days on screen. */
	events: readonly TimeSpan[];
	/** When today is on screen: the minute now and today's events. */
	today: { now: number; events: readonly TimeSpan[] } | null;
	/** How many minutes the grid shows at once. */
	visible: number;
}

/**
 * The minute the grid opens at. While today has something to come: an hour before now, down to
 * the half hour, or the start of what is under way if earlier, as long as now stays on screen. Otherwise half an hour
 * before the first event, moved up if needed so the screen doesn't end in empty hours the last
 * event (a point in time aside, such as a 23:59 deadline) doesn't reach. A top edge that still
 * cuts a card lands on a whole hour, in line with the grid. In a window that shows less than an
 * hour, now comes before both: it never opens after it.
 */
export function openingMinute({ window, events: all, today: day, visible }: Opening): number {
	const events = timed(all);
	const today = day && { now: day.now, events: timed(day.events) };
	const lowest = Math.max(window.start, window.end - visible);
	const clamp = (minute: number) => Math.min(lowest, Math.max(window.start, minute));
	const ranges = events.map(paddedRange);
	const now = today?.now ?? null;
	const ahead =
		today !== null &&
		(ranges.length === 0 || today.events.some((event) => paddedRange(event).end > today.now));
	let target: number;
	if (today !== null && ahead) {
		const running = today.events
			.map(paddedRange)
			.filter((range) => range.start <= today.now && today.now < range.end)
			.map((range) => range.start - 10);
		const hourBefore = Math.floor((today.now - 60) / 30) * 30;
		const latest = Math.min(today.now - 10, today.now + 30 - visible);
		target = clamp(Math.max(Math.min(hourBefore, ...running), latest));
	} else if (ranges.length === 0) {
		return window.start;
	} else {
		const first = Math.min(...ranges.map((range) => range.start));
		const timed = events.filter((event) => event.end > event.start).map(paddedRange);
		const last = Math.max(...(timed.length > 0 ? timed : ranges).map((range) => range.end));
		target = clamp(Math.min(first - 30, last + 30 - visible));
	}
	const cuts = ranges.some((range) => range.start < target && range.end > target + 15);
	if (!cuts || target % 60 === 0) return target;
	const hour = Math.floor(target / 60) * 60;
	if (!ahead || now === null || hour + visible >= now + 30) return clamp(hour);
	return hour + 60 > now ? target : clamp(hour + 60);
}

export function clampZoom(zoom: number): number {
	return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom));
}

/**
 * The scroll offset that keeps the content under a pinch's focal point still as the zoom
 * changes by `factor`.
 */
export function pinchScroll(scroll: number, focalY: number, factor: number, max: number): number {
	return Math.min(max, Math.max(0, (scroll + focalY) * factor - focalY));
}
