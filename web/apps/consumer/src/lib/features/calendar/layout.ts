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

/**
 * Places one day's events in lanes: each, in start order, takes the first lane free at its
 * start; every event of a cluster of overlapping events then gets an equal share of the column,
 * so a pair splits it in halves while a lone event spans it whole.
 */
export function layoutDay<T extends TimeSpan>(events: readonly T[]): Placement<T>[] {
	const items = timed(events)
		.map((item) => ({ item, ...paddedRange(item), lane: 0 }))
		.sort((a, b) => a.start - b.start || a.end - b.end);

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

/** A stacked card's step to the right: each lane's, unless it must leave more (`CardBox.indent`). */
export const STACK_STEP = 6;

/** Where a card is drawn in its day column, in px from the top of the window. */
export interface CardBox {
	top: number;
	height: number;
	/**
	 * Stacked only: how far right of the column's lead the card starts, where it cannot leave the
	 * top of a card under it in sight (both too short) and leaves a strip of its side instead.
	 */
	indent?: number;
	/** Stacked only: not drawn, for want of room; the "+N" in its stack's last place counts it. */
	hidden?: boolean;
	/** Stacked only: drawn as "+N" in place of the card, for it and the `more - 1` hidden after it. */
	more?: number;
}

/** A card's box from its padded minutes: a pixel's gap above it and below it. */
export function cardBox(placed: TimeSpan, origin: number, minutePx: number): CardBox {
	return {
		top: (placed.start - origin) * minutePx + 1,
		height: Math.max(8, (placed.end - placed.start) * minutePx - 2)
	};
}

/**
 * The boxes of one day's cards when a column too narrow for lanes stacks them instead, each drawn
 * over the ones before it (`layoutDay`'s order). Every card starts at least {@link STACK_REVEAL}
 * below the top of each earlier card it overlaps, as that one ended up, so both labels stay
 * readable and what shows of the covered card is still a whole target to tap (WCAG 2.5.8's 24 px).
 * Measured from where the earlier cards were put, not from their start: two cards nudged down
 * would otherwise leave a third, starting a little later, all but covering the second. A card is
 * nudged down by shortening it, its end staying where its time ends, and is never shorter than
 * that much.
 *
 * A card too short for that (a stack deeper than its time is tall) starts {@link STACK_REVEAL} right
 * of each card whose top it still covers instead, past the lane's own step, so a strip of that
 * card's side stays in sight, all down its height. Its time is never misdrawn to make room. Past
 * `maxIndent`, where the column has no strip left to give, the cards are not drawn: the last one
 * drawn of their stack becomes "+N" (`more`), which opens the day, as a month's day does.
 */
export function stackBoxes(
	placements: readonly (TimeSpan & { lane?: number })[],
	origin: number,
	minutePx: number,
	maxIndent = Number.POSITIVE_INFINITY
): CardBox[] {
	const boxes: CardBox[] = [];
	/* How far right each card starts: its lane's step, or its indent. */
	const lead = (index: number) => boxes[index].indent ?? (placements[index].lane ?? 0) * STACK_STEP;
	/* The drawn cards before `index` that it overlaps, as layoutDay orders them. */
	const under = (index: number) =>
		boxes
			.map((_, before) => before)
			.filter(
				(before) => !boxes[before].hidden && placements[before].end > placements[index].start
			);
	placements.forEach((placed, index) => {
		const box = cardBox(placed, origin, minutePx);
		const covered = under(index);
		let floor = box.top;
		for (const before of covered) floor = Math.max(floor, boxes[before].top + STACK_REVEAL);
		const nudge = Math.min(floor - box.top, Math.max(0, box.height - STACK_REVEAL));
		const top = box.top + nudge;
		const stacked: CardBox = { top, height: Math.max(STACK_REVEAL, box.height - nudge) };
		let indent: number | undefined;
		for (const before of covered) {
			if (top < boxes[before].top + STACK_REVEAL)
				indent = Math.max(indent ?? 0, lead(before) + STACK_REVEAL);
		}
		if (indent !== undefined && indent > maxIndent && covered.length > 0) {
			// No strip left: the last card drawn of the stack counts this one in its "+N".
			const last = boxes[covered[covered.length - 1]];
			last.more = (last.more ?? 1) + 1;
			stacked.hidden = true;
		} else if (indent !== undefined && indent > (placed.lane ?? 0) * STACK_STEP) {
			stacked.indent = indent;
		}
		boxes.push(stacked);
	});
	return boxes;
}

/** Odd hour lines and labels fade out as the grid shrinks: hidden below ~36 px per hour. */
export function oddHourAlpha(minutePx: number): number {
	return Math.min(1, Math.max(0, (minutePx - 0.6) / (0.85 - 0.6)));
}

export type Density = 'dot' | 'mini' | 'label' | 'icon' | 'compact' | 'tight' | 'full';

/** The widths, in CSS px at the card's fonts, of what a card can print. */
export interface CardText {
	/** The title's longest word, at the full card's title font. */
	word: number;
	/** The time range, at the full card's time font. */
	range: number;
	/** The short label ("ASD"), at the icon card's font. */
	label: number;
	/** The start time, at the icon card's font. */
	start: number;
}

/** Horizontal padding of a full card and of an icon card, accent stripe included. */
export const FULL_PADDING = 23;
export const ICON_PADDING = 9;

/** The smaller type of compact and tight cards against the full card's: 12 and 10 px for 14 and 11. */
const TITLE_SMALL = 12 / 14;
const TIME_SMALL = 10 / 11;

/**
 * How much a card of this size can say, in CSS pixels. Android's height thresholds; across, a
 * card prints its title only where the title's longest word and the time range fit whole (in
 * smaller type if need be: `tight`), else the short label over the start time, the label alone,
 * or a dot when not even the label fits.
 */
export function cardDensity(width: number, height: number, text: CardText): Density {
	if (height < 14) return 'dot';
	if (height < 28) return 'mini';
	const room = width - FULL_PADDING;
	const fits = (scale: number, timeScale: number) =>
		width >= 50 && text.word * scale <= room && text.range * timeScale <= room;
	if (fits(TITLE_SMALL, TIME_SMALL)) {
		if (height < 40) return 'compact';
		return fits(1, 1) ? 'full' : 'tight';
	}
	const narrow = width - ICON_PADDING;
	if (text.label > narrow) return 'dot';
	return text.start > narrow ? 'label' : 'icon';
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
 * cuts a card lands on a whole hour, in line with the grid.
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
		target = clamp(Math.max(Math.min(hourBefore, ...running), today.now + 30 - visible));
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
	const keepsNow = ahead && now !== null ? hour + visible >= now + 30 : true;
	return clamp(keepsNow ? hour : hour + 60);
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
