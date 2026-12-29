import { fixedRoom, systemEdges, untransformed } from '#lib/ui/windowRoom.ts';
import { pinchScale } from '#lib/ui/viewport.ts';

/** Where an event's details go when placed by hand (EventPopover.svelte), and how they follow. */

export interface Box {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

/** The space kept between the details and their card, and between them and the window's edge. */
const GAP = 8;

/** What the window's edges keep for the system. */
const NO_EDGES = { top: 0, bottom: 0 };

/**
 * The details' top-left corner beside their card: after it, before it, below or above it, as the
 * anchored placement tries them, and inside the window; where no side has room, inside the window
 * over it.
 */
export function placeBeside(
	card: Box,
	size: { width: number; height: number },
	window: { width: number; height: number },
	system: { top: number; bottom: number } = NO_EDGES
): { x: number; y: number } {
	const { width: w, height: h } = size;
	const clampX = (value: number) => Math.max(GAP, Math.min(value, window.width - w - GAP));
	const highest = system.top + GAP;
	const lowest = window.height - system.bottom - GAP;
	const clampY = (value: number) => Math.max(highest, Math.min(value, lowest - h));
	if (card.right + GAP + w <= window.width - GAP)
		return { x: card.right + GAP, y: clampY(card.top) };
	if (card.left - GAP - w >= GAP) return { x: card.left - GAP - w, y: clampY(card.top) };
	if (card.bottom + GAP + h <= lowest) return { x: clampX(card.left), y: card.bottom + GAP };
	if (card.top - GAP - h >= highest) return { x: clampX(card.left), y: card.top - GAP - h };
	return { x: clampX(card.right + GAP), y: clampY(card.top) };
}

/** Where the details were put, and in a zoomed page what for: the card on it, their size, the window. */
export interface Placed {
	x: number;
	y: number;
	by?: number[];
}

/**
 * `placeBeside` for `position: fixed`: in the window, which in a page zoomed with two fingers is in
 * Safari the part on screen, counted from the corner such a page has out of sight (`fixedRoom`).
 * There they stay where they were (`last`) while two fingers only move over the page, and inside the
 * page: larger than the part on screen, what is left of them is reached by moving on.
 */
export function placeOnScreen(
	card: Box,
	size: { width: number; height: number },
	last?: Placed
): Placed {
	const { innerWidth: width, innerHeight: height } = window;
	const system = systemEdges();
	const { x, y } = placeBeside(card, size, { width, height }, system);
	if (pinchScale() === 1) return { x, y };
	const page = fixedRoom();
	const by = [
		card.left - page.left,
		card.top - page.top,
		card.right - page.left,
		card.bottom - page.top,
		size.width,
		size.height,
		width,
		height
	];
	// Zoomed, Safari tells the same place up to a pixel differently.
	if (last?.by?.every((value, at) => Math.abs(value - by[at]) < 2)) return last;
	const right = page.right - page.left - size.width - GAP;
	const lowest = page.bottom - page.top - system.bottom - size.height - GAP;
	return {
		x: Math.max(GAP, Math.min(x - page.left, right)),
		y: Math.max(system.top + GAP, Math.min(y - page.top, lowest)),
		by
	};
}

/** How far the details may stand from their card: their 8 px margin, with room to spare. */
const BESIDE = 24;

/**
 * Whether details the browser placed, their card in the window, cross the window's edge, lie in what
 * the system keeps of it, or are not next to the card: on one side of it and overlapping it the other
 * way. Measured where they stand once open: drawn a little smaller as they open, they seemed to end up
 * to 5 px before they did.
 */
export function notBeside(details: HTMLElement, card: Element): boolean {
	const c = card.getBoundingClientRect();
	const d = untransformed(details);
	const { innerWidth, innerHeight } = window;
	if (c.right <= 0 || c.left >= innerWidth || c.bottom <= 0 || c.top >= innerHeight) return false;
	const system = systemEdges();
	if (d.left < 0 || d.right > innerWidth) return true;
	if (d.top < system.top || d.bottom > innerHeight - system.bottom) return true;
	const overlap = (a0: number, a1: number, b0: number, b1: number) =>
		Math.min(a1, b1) > Math.max(a0, b0);
	const near = (gap: number) => Math.abs(gap) <= BESIDE;
	const sideways =
		overlap(d.top, d.bottom, c.top, c.bottom) && (near(d.left - c.right) || near(c.left - d.right));
	const stacked =
		overlap(d.left, d.right, c.left, c.right) && (near(d.top - c.bottom) || near(c.top - d.bottom));
	return !sideways && !stacked;
}

type Listening = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;

/**
 * Places the details again, once a frame at most, whenever anything scrolls (the page, the week
 * strip under the cards) or the window changes size, until the returned function stops it.
 */
export function followWhileOpen(
	place: () => void,
	{
		document: doc = document,
		window: win = window,
		frame = (run: () => void) => requestAnimationFrame(run),
		cancel = (id: number) => cancelAnimationFrame(id)
	}: {
		document?: Listening;
		window?: Listening;
		frame?: (run: () => void) => number;
		cancel?: (id: number) => void;
	} = {}
): () => void {
	let pending: number | undefined;
	const follow = () => {
		if (pending !== undefined) return;
		pending = frame(() => {
			pending = undefined;
			place();
		});
	};
	const scrolling = { capture: true, passive: true } as const;
	doc.addEventListener('scroll', follow, scrolling);
	win.addEventListener('resize', follow);
	return () => {
		doc.removeEventListener('scroll', follow, scrolling);
		win.removeEventListener('resize', follow);
		if (pending !== undefined) cancel(pending);
		pending = undefined;
	};
}
