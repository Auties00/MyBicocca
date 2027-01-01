// An iPad's window sized by dragging its corner, and where the system stops it: iPadOS makes no window
// narrower or lower than it sees fit, nor larger than the screen. Which size that is, each run asks.
import { DeviceFault } from '../device.ts';

export interface Size {
	width: number;
	height: number;
}
type Side = keyof Size;
/** A window on the screen, in points. */
export interface Card extends Size {
	x: number;
	y: number;
}
const START = { width: 'x', height: 'y' } as const;
const SIDES: Side[] = ['width', 'height'];

/**
 * The smallest window iPadOS 26.5 gave, in points, its corner dragged further twice (iPad Air 11,
 * rented Mac, 25 Dec 2026). What a run may accept, not what it asks for: a system that goes lower is
 * tested lower, and a window that stops above this is a fault.
 */
export const SMALLEST: Size = { width: 375, height: 486 };

/**
 * Where windows stopped in this run: asked for once, then not dragged against again. `places`: where on the
 * screen a side was held short of its size. They say where not to go, never that a size cannot be had.
 * `nearest`: the last window that was as near to a size as the system lets it, and what was asked for: the
 * same size asked for page after page is not dragged for again ("no text under 11px" on a turned iPad: 844
 * of 848 points asked for at each page, given up after 15 minutes, 26 Dec 2026).
 */
export type Limits = Partial<Record<Side, { least?: number; most?: number }>> & { places?: Partial<Record<Side, number[]>>; nearest?: { asked: string; card: Card; page: Size } };

export interface Corner {
	/** The page's viewport, in CSS pixels. */
	page(): Promise<Size>;
	card(): Promise<Card>;
	/** Drags the window's corner by this much and gives the window it left. */
	drag(dx: number, dy: number): Promise<Card>;
	/** Drags the whole window by this much and gives where it then is. */
	move(dx: number, dy: number): Promise<Card>;
	/** Waits a little for the page to follow its window. */
	wait(): Promise<void>;
	/** Shuts what the browser itself has opened beside the page, where it says that there is such a thing. */
	closeSide(): Promise<void>;
	readonly screen: Size;
	readonly pointsPerCss: number;
	/** The most the browser's bars take of a wide window, where that is more than Safari's. */
	readonly bars?: number;
	readonly limits: Limits;
}

/** Whether a side that no longer follows the corner stands at the system's own limit. */
const stopped = (side: Side, at: number, smaller: boolean, screen: Size) => (smaller ? at <= SMALLEST[side] + 1 : at >= screen[side] - 1);

const close = (a: number, b: number) => Math.abs(a - b) <= 1;

/** iPadOS 26.5 swallows the start of a short drag: 5 points did nothing, 22 moved the corner by 14. */
const SHORT = 40;
/** Dragged away first by this much, the way to the size asked for is long enough. */
const AWAY = 100;

/**
 * The screen's edge catches a corner let go this near to it: 812 asked, the corner let go at 812 four
 * times, the window 820 wide each time (iPadOS 26.5); 806 of an iPad's 820 let go six times on 27.2, eighteen
 * drags to and fro (1280x720 asked, CI run 52878852159). No window of such a size can be had. Only a side the edge
 * has taken twice is given up on.
 */
const CAUGHT = 20;

/**
 * A window that does not stand at the screen's start has to end this far from the other edge, which catches
 * its corner as well: 768 asked of a window at 40, the corner let go at 814 and at 820 each time, at 808 and
 * at 802, twenty drags long (iPadOS 26.5, 26 Dec 2026).
 */
const EDGE = 20;

/**
 * How far a side is to end from every place known to hold it, for the place not to have it: iPadOS 26.5
 * stops a window's foot above the Dock, at 1057, whether it is let go at 1039, 1070, 1072 or 1077 (390x844
 * asked, ten drags), and stopped it at 949 too.
 */
const CLEAR = 30;

/**
 * How far apart a corner may come to rest at a place that holds it: at 1030, 1028 and 1026 in turn, where
 * it was to be at 1020 (1440x900 asked, the window at 32, iPadOS 26.5).
 */
const HELD = 4;

/**
 * A window as high as the screen has its one corner at its outer side, the left one of a window that
 * stands left (iPadOS 26.5: at 0,1180 of a window 694 wide at 0): dragged to the right, it made the
 * window narrower (1133x744 after 744x1133: 661). Made lower by this much, it has the right one again.
 */
const LOWER = 200;

/**
 * The most of a window's height Safari's bars take, in points, with 20 to spare: 88 in a wide window, and
 * 170 in a narrow one, which has a phone's bars, one above the page and one under it. At the screen's top
 * it is 22 more, for the status bar over the window (iPadOS 26.5: 88 at 568x486 and 820x486, 110 at
 * 820x1180, 170 at 375x705, 192 at 411x1079 and 505x1079). They fold away as a page scrolls.
 */
const barsAt = (width: number) => (width < 568 ? 212 : 130);
/**
 * The same of Firefox's, which are as high in a wide window: 146 at 1180x525, 1180x627 and 1180x820, 138 at
 * 590x525 (iPadOS 27.2, another Mac, 29 Dec 2026).
 */
export const FIREFOX_BARS = 170;

/** What a side makes of a drag: how much it goes for each point, and the points it stops short (less than none: goes further). */
interface Gain {
	follows: number;
	lost: number;
}

/**
 * Drags the corner until the page has the size asked for, or as near as the system lets it: gives the
 * page's size. A side against its limit is not dragged on.
 *
 * One side after the other, the width first: a drag across loses its points on both sides by its angle,
 * so that neither came to rest (667x375 asked: ten drags, 667x645), and how much of the window Safari's
 * own bars take changes with its width. How far a side goes with the corner is measured at each drag,
 * for a window that is as narrow or as wide as it gets (iPadOS 26.5 then keeps its middle where it is,
 * and it grows by twice the drag) apart from one that is not (the corner stops about 7 points short).
 * The height of such a window has the screen's top as well: its top stops there while its foot goes on
 * with the corner, one point a point, and comes down again only once the foot is as far from the middle
 * (820 wide, its foot at 1100, 1000, 1100, 1110: from 0, 65, 0, 0; its middle at 532 throughout).
 *
 * The page is asked too, not the window alone: one that is wider or higher than its window, or has not
 * followed it, is a fault whatever the window's size is (a layout too wide for its window says so by its
 * width, and would pass as the system's limit).
 *
 * The corner goes no further than the screen's edge: a window 580 wide at 140 stopped at 680 of the
 * 820 the screen has (fourteen drags). It is moved towards the screen's start first, as a person would,
 * and back onto the screen at the end, where its middle staying in place took it over the edge.
 */
export async function sizeWindow(c: Corner, asked: Size): Promise<Size> {
	let card = await c.card();
	let page = await c.page();
	const fits = (side: Side) => {
		const taken = card[side] - page[side] * c.pointsPerCss;
		return side === 'width' ? Math.abs(taken) <= 2 : taken >= -2 && taken <= Math.max(barsAt(card.width), c.bars ?? 0);
	};
	const size = `${asked.width}x${asked.height}`;
	const known = c.limits.nearest;
	if (known?.asked === size && SIDES.every((side) => card[side] === known.card[side] && card[START[side]] === known.card[START[side]] && page[side] === known.page[side])) return page;
	/** The page's size, once it fits its window. */
	const read = async () => {
		page = await c.page();
		for (let i = 0; !SIDES.every(fits); i++) {
			if (i === 8) throw new DeviceFault(`${size} asked: the window is ${card.width}x${card.height} points, but its page says it is ${page.width}x${page.height}${c.pointsPerCss === 1 ? '' : ` at ${c.pointsPerCss} points a pixel`}. It does not follow its window, or is laid out wider`);
			await c.wait();
			// Narrower than its window: the browser's own sidebar may stand beside it.
			if (i === 1 && card.width - page.width * c.pointsPerCss > 2) await c.closeSide();
			page = await c.page();
		}
	};
	const off = (side: Side) => (asked[side] - page[side]) * c.pointsPerCss;
	/** Where a side dragged away first is to come back to: as its page showed before, as the bars may take another height where it now is. */
	const goal: Partial<Record<Side, number>> = {};
	/** By how much a side is to go: to where the page would be right, no further than the limit found. */
	const way = (side: Side) => {
		if (close(asked[side], page[side]) || caught[side] > 1) return 0;
		const { least = -Infinity, most = Infinity } = c.limits[side] ?? {};
		const by = Math.min(most, Math.max(least, goal[side] ?? card[side] + off(side))) - card[side];
		return Math.abs(by) <= 1 ? 0 : by;
	};
	const gains: Record<'held' | 'free', Gain> = { held: { follows: 2, lost: 0 }, free: { follows: 1, lost: 7 } };
	const moved = { width: 0, height: 0 };
	/** How often the screen's edge took a side that was let go short of it. */
	const caught = { width: 0, height: 0 };
	/** Where drags towards the size asked for left the corner. */
	const left: Record<Side, number[]> = { width: [], height: [] };
	/** How often a side was moved on from a place that held it. */
	const aside = { width: 0, height: 0 };
	/** Sides seen to go with the corner: only such a one says where the system stops it. */
	const followed = new Set<Side>();
	/** Where a drag away left the corner. */
	const rested: Partial<Record<Side, number>> = {};
	/**
	 * What a drag loses of a height whose top is at the screen's, or comes there: nothing as wide as the screen, 6 or
	 * 7 points at 375 (from y 32 to the top as well: 989 for 996, nine times over, iPadOS 26.5 on its side, 27 Dec 2026).
	 */
	let topLost = 0;
	const places = (side: Side) => c.limits.places?.[side] ?? [];
	const clear = (side: Side, end: number) => Math.min(Infinity, ...places(side).map((place) => Math.abs(end - place)));
	/**
	 * Whether a window as narrow or as wide as it gets keeps its middle where it is, once a drag has shown it.
	 * One that was moved by hand does not: its start stays, and its end goes with the corner (iPadOS 26.5, 26 Dec 2026).
	 */
	let middle: boolean | undefined;
	/** Whether a window neither as narrow nor as wide as it gets was seen to keep its middle all the same. */
	let drifts = false;
	/** The width of the window whose height was dragged last: how a height goes changes with it. */
	let measured: number | undefined;
	/** The window moved: the page may have another height there, and no side is on its way back any more. */
	const move = async (dx: number, dy: number) => {
		card = await c.move(dx, dy);
		await read();
		for (const side of SIDES) {
			delete goal[side];
			delete rested[side];
			left[side] = [];
		}
		middle = false;
		measured = undefined;
	};
	/**
	 * How far to move the window for a side to end clear of every place that holds it; 0 when the screen has no
	 * room for that. The window as it still is has to stay on the screen too: its corner went over the lower edge
	 * with one 1108 high moved to 112, and none could be dragged any more (iPadOS 26.5, 26 Dec 2026).
	 */
	const elsewhere = (side: Side, size: number) => {
		const at = card[START[side]];
		let best = 0;
		let most = CLEAR - 1;
		// The screen's own start last: the bars take more there.
		for (let start = 0; start + Math.max(size, card[side]) < c.screen[side] - 2; start += 4) {
			if (start && start + size > c.screen[side] - EDGE) break;
			const by = start - at;
			const room = Math.min(2 * CLEAR, clear(side, start + size)) - (start < SHORT ? CLEAR : 0);
			if (Math.abs(by) >= SHORT && (room > most || (room === most && Math.abs(by) < Math.abs(best)))) [best, most] = [by, room];
		}
		return best;
	};
	for (let drags = 0; drags < 18; drags++) {
		const side = SIDES.find((s) => way(s));
		if (!side) break;
		if (side === 'width' && card.height >= c.screen.height - 1) {
			card = await c.drag(0, -LOWER);
			await read();
			continue;
		}
		const held = card.width <= (c.limits.width?.least ?? SMALLEST.width) + 1 || card.width >= c.screen.width - 1;
		if (held && side === 'height' && measured !== card.width) {
			measured = card.width;
			topLost = card.width >= c.screen.width - 1 ? 0 : 7;
			gains.held = { follows: middle === false ? 1 : 2, lost: topLost };
		}
		// iPadOS 27.2 keeps the middle of any window until it is moved by hand: its height went twice as far as the
		// corner, then once as far with its top at the screen's, and 18 drags to and fro did not give 700x450 or
		// 700x500 (CI run 53017330283). Moved on once, its top stays and its foot goes with the corner.
		if (!held && drifts && side === 'height' && middle !== false) {
			const on = elsewhere(side, card[side] + way(side));
			if (on) {
				await move(0, on);
				gains.free = { follows: 1, lost: 7 };
				continue;
			}
		}
		const gain = gains[held ? 'held' : 'free'];
		const wanted = way(side);
		let by = wanted / gain.follows;
		by += Math.sign(by) * gain.lost;
		// The top at the screen's, or on its way there: the foot goes with the corner, to where it is to be.
		const foot = card.y + card.height;
		const topped = held && side === 'height' && (card.y < 1 || (middle !== false && wanted / 2 > card.y));
		if (topped) by = card.height + wanted - foot + Math.sign(card.height + wanted - foot) * topLost;
		// A place known to hold the size asked for: the window is moved on before it is dragged there.
		const both = held && middle !== false && card[START[side]] >= 1 ? Math.min(card[START[side]], wanted / 2) : 0;
		const there = card[START[side]] + card[side] + wanted - both;
		if (aside[side] < 3 && clear(side, there) < CLEAR) {
			const on = elsewhere(side, card[side] + wanted);
			if (on) {
				aside[side]++;
				await move(side === 'width' ? on : 0, side === 'height' ? on : 0);
				continue;
			}
		}
		const straight = Math.abs(by) >= SHORT;
		if (straight) delete goal[side];
		else {
			goal[side] = card[side] + wanted;
			// Away from where it is to go, so that the way back is long; the other way where there is no room.
			let away = -Math.sign(wanted) * AWAY;
			const then = card[side] + away * gain.follows;
			// Nor over the screen's edge once the window was moved on: it would be moved back for it.
			const beyond = aside[side] > 0 && card[START[side]] + card[side] + away > c.screen[side] - 1;
			if (beyond || then < (c.limits[side]?.least ?? SMALLEST[side]) || then > (c.limits[side]?.most ?? c.screen[side])) away = -away;
			// Nor to a place that would hold it: what a drag away does there says nothing of the way back.
			if (clear(side, card[START[side]] + card[side] + away) < CLEAR) away *= 1.6;
			by = away;
		}
		const beyond = card[START[side]] + card[side] + by - (c.screen[side] - 1);
		if (by > 0 && (beyond > 0 || there > c.screen[side] - EDGE) && card[START[side]] > 0 && moved[side] < 3) {
			moved[side]++;
			await move(side === 'width' ? -card.x : 0, side === 'height' ? -card.y : 0);
			continue;
		}
		const before = card[side];
		const start = card[START[side]];
		const atTop = topped && card.y < 1;
		card = await c.drag(side === 'width' ? by : 0, side === 'height' ? by : 0);
		await read();
		const went = Math.abs(card[side] - before);
		if (held && went > 1 && start >= 1) middle = Math.abs(card[START[side]] - start) > 1;
		if (!held && went > 1 && side === 'height' && Math.abs(card[START[side]] - start) > 1) drifts = true;
		if (went > 1) followed.add(side);
		else if (!followed.has(side) && stopped(side, card[side], by < 0, c.screen)) {
			// Where a limit is known to be, and nothing moved: the limit, or a corner that was not caught.
			// Told apart by a drag the other way.
			card = await c.drag(side === 'width' ? -Math.sign(by) * AWAY : 0, side === 'height' ? -Math.sign(by) * AWAY : 0);
			await read();
			if (Math.abs(card[side] - before) > 1) followed.add(side);
			continue;
		}
		const end = card[START[side]] + card[side];
		if (by > 0 && card[side] >= c.screen[side] - 1 && off(side) < -1 && -off(side) <= CAUGHT) caught[side]++;
		// Twice at the same place short of the size: the place holds it, and the next turn moves the window on.
		else if (straight && end < c.screen[side] - 1 && way(side)) {
			if (left[side].some((was) => Math.abs(was - end) <= HELD)) c.limits.places = { ...c.limits.places, [side]: [...places(side), end] };
			left[side].push(end);
		}
		// Well short of where the corner went, and where a limit may be: that is the limit. A side that came
		// there by going further than expected has shown how it follows, as any other (812 asked, 720 to 820
		// six times over).
		if (stopped(side, card[side], by < 0, c.screen) && went < (Math.abs(by) - (atTop ? topLost : gain.lost)) * (atTop ? 1 : gain.follows) - 3) {
			c.limits[side] = { ...c.limits[side], [by < 0 ? 'least' : 'most']: card[side] };
		} else if (topped && card.y < 1) {
			topLost = Math.min(12, Math.max(0, Math.abs(by) - Math.abs(card.height - foot)));
		} else if (topped || (held && side === 'height' && card.y < 1)) {
			// How far the height went with the top at the screen's says nothing of how it goes elsewhere.
		} else if (straight || rested[side] === undefined || Math.abs(rested[side] - end) > HELD) {
			// A drag away that ends where the last one did teaches nothing new, and may teach wrong: a place
			// that holds the corner cuts it short or draws it on (above the Dock, 1600x1000 asked: 998 and 1011
			// in turn until the drags ran out).
			if (!straight) rested[side] = end;
			gain.follows = went > Math.abs(by) * 1.5 ? 2 : 1;
			gain.lost = Math.min(12, Math.max(-12, Math.abs(by) - went / gain.follows));
		}
	}
	const hidden = { x: Math.max(0, -card.x), y: Math.max(0, -card.y) };
	if (hidden.x > 1 || hidden.y > 1) card = await c.move(hidden.x, hidden.y);
	await read();
	const at = (side: Side) => {
		if (caught[side] > 1) return true;
		const limit = c.limits[side]?.[off(side) < 0 ? 'least' : 'most'];
		return limit !== undefined && close(card[side], limit);
	};
	const given = `${page.width}x${page.height}`;
	if (!SIDES.every((side) => close(asked[side], page[side]) || at(side))) throw new DeviceFault(`iPadOS gave the window a ${given} viewport, not ${size}`);
	const accepted = SIDES.filter((side) => !close(asked[side], page[side])).map((side) =>
		caught[side] > 1 ? `the screen's whole ${side}, ${card[side]} points, whose edge catches a corner so near` : off(side) < 0 ? `its ${side === 'width' ? 'narrowest' : 'lowest'} window, ${card[side]} points` : `the screen's whole ${side}, ${card[side]} points`
	);
	if (accepted.length) {
		c.limits.nearest = { asked: size, card, page };
		console.log(`window: asked ${size}, the system gives ${given}: ${accepted.join(' and ')}`);
	}
	return page;
}
