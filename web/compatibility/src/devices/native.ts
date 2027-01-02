// Native taps on phones: the page paints three marker pixels (MARKERS in src/page/contract.ts) on
// the control; these find them in a screenshot, so a tap goes where the control is drawn, not where
// the layout says it should be.
//
// The three markers sit in one column, top to bottom, the middle one halfway between the others
// (src/page's `paint`). Each is drawn at the page's device pixel ratio, so in the screenshot it is a
// small blob of pixels rather than one: blobs are found per colour, and a set is a magenta blob above
// a green one above a blue one, in one column, evenly spaced, of about the same size. The tap goes to
// the middle (green) blob. A set whose top or bottom blob is smaller than the others is partly under
// something (a bar, the keyboard, another layer) and does not count.
import { PNG } from 'pngjs';
import { LINE, MARKERS, type Rect, type Viewport } from '../page/contract.ts';
import type { Point } from './device.ts';

/** What a search for the markers found. The reasons feed the step's error message. */
export type Markers =
	| { found: Point }
	| { missing: true; screen: { width: number; height: number } }
	/** Some colours seen, not all three in a column: something covers part of the control. */
	| { covered: true; seen: number }
	/** More than one set: the screenshot holds two copies of the control. */
	| { ambiguous: true; count: number };

/** What one screenshot shows: the marks, and whether it is of the page as it is now. */
export interface Seen {
	markers: Markers;
	current: boolean;
}

/** Why a search found no control to press, for the step's error message. */
export function explainMarkers(markers: Markers): string {
	if ('missing' in markers)
		return `no marker on the ${markers.screen.width}×${markers.screen.height} screen: something hides the control (the keyboard, a bar, another window)`;
	if ('covered' in markers) return `partly covered: ${markers.seen} of the 3 marker colours seen, not a whole set in one column`;
	if ('ambiguous' in markers) return `ambiguous: ${markers.count} copies of the control on screen`;
	return 'found';
}

/**
 * Whether a control whose markers no screenshot showed has left the place it was marked at: something
 * came into the page above it. Only then may it be sought again. One still in its place is hidden, and
 * one that is gone (`now` undefined) was taken away: both fail.
 */
export function leftItsPlace(marked: Rect, now: Rect | undefined): boolean {
	return !!now && (Math.abs(now.x - marked.x) > 1 || Math.abs(now.y - marked.y) > 1);
}

/**
 * Whether a control moved only because the page scrolled under it, by just as much: thrown back by the
 * browser, or scrolled by somebody. One that moved in a page that stood still was moved by the app.
 */
export function wentWithPage(before: { rect: Rect; viewport: Viewport }, after: { rect: Rect; viewport: Viewport }): boolean {
	const scrolled = after.viewport.scrollY - before.viewport.scrollY;
	return Math.abs(scrolled) > 1 && Math.abs(after.rect.y - before.rect.y + scrolled) <= 1 && Math.abs(after.rect.x - before.rect.x) <= 1;
}

/** A control the page has marked: its box, and the window it stands in. */
export interface Placed {
	rect: Rect;
	viewport: Viewport;
	/** How often the window had changed its size by then. */
	resizes?: number;
}

/**
 * Whether the window changed its size between two looks at a control that stands where it stood: what the screen
 * showed meanwhile may have been another place. A keyboard came and went by itself within 0.8 s, and the marks were
 * found where it had lifted the search to (android-32-tablet-chrome-1, CI run 53017330283). Only where a keyboard
 * makes the window smaller, as on the app's pages on Android (`interactive-widget=resizes-content`): elsewhere, and
 * on iOS, it takes its room from the visual viewport alone, and this tells nothing.
 */
export const resizedMeanwhile = (before: Placed, after: Placed) => before.resizes !== after.resizes;

/**
 * How far the part of the page on the screen has to move to show the whole control, in CSS px; null where it
 * shows it, or where the page isn't zoomed (then a scroll is what brings a control into view). Firefox zooms
 * its desktop site to a field a person types in and leaves it so on the next pages: the side bar was a pan
 * away, its "Servizi" 126 px left of the screen (an unfolded foldable, CI run 52878852159).
 */
export function panFor({ rect, viewport: { innerWidth, innerHeight, visual } }: Placed): { x: number; y: number } | null {
	if (visual.width >= innerWidth - 2) return null;
	const by = (from: number, size: number, shown: number, room: number, whole: number) => {
		const [start, end] = [from - 8, from + size + 8];
		const to = start < shown || size + 16 > room ? start : end > shown + room ? end - room : shown;
		return from >= shown && from + size <= shown + room ? 0 : clamp(to, 0, Math.max(0, whole - room)) - shown;
	};
	const pan = {
		x: by(rect.x, rect.width, visual.offsetLeft, visual.width, innerWidth),
		y: by(rect.y, rect.height, visual.offsetTop, visual.height, innerHeight)
	};
	return Math.abs(pan.x) > 1 || Math.abs(pan.y) > 1 ? pan : null;
}

/** Whether the page view moved or changed size between two looks: its visual viewport's place or height. */
export function viewMoved(a: Viewport, b: Viewport) {
	return (
		Math.abs(a.visual.offsetTop - b.visual.offsetTop) > 1 ||
		Math.abs(a.visual.height - b.visual.height) > 1 ||
		Math.abs(a.innerHeight - b.innerHeight) > 1
	);
}
export const viewText = (v: Viewport) => `${Math.round(v.innerHeight)} high, visual ${Math.round(v.visual.height)} at ${Math.round(v.visual.offsetTop)}`;

/** Where a control stands, and in which page, for an error. */
export const standing = (at: Placed) => `${Math.round(at.rect.x)},${Math.round(at.rect.y)} in a page scrolled ${Math.round(at.viewport.scrollY)}`;

/** How far above the bottom of what shows a control is scrolled before a second look (`liftFromBottom`). */
export const LIFT_EDGE = 48;

/** The time between two looks at a control that moved or was half covered, to see it hold still. */
const SETTLE = 600;
/** How long a control that moved or was half covered may take to hold still before it fails. */
const SETTLE_LIMIT = 5000;

/**
 * Waits, up to SETTLE_LIMIT ms, until the marked control's box and the page view are the same in two
 * looks SETTLE ms apart. False where they never are: that control fails.
 */
export async function holdsStill(
	target: () => Promise<Placed | null>,
	sleep: (ms: number) => Promise<unknown>,
	clock: () => number = Date.now
): Promise<boolean> {
	const end = clock() + SETTLE_LIMIT;
	let last = await target();
	while (clock() < end) {
		await sleep(SETTLE);
		const now = await target();
		if (last && now && Math.abs(now.rect.x - last.rect.x) <= 1 && Math.abs(now.rect.y - last.rect.y) <= 1 && !viewMoved(last.viewport, now.viewport))
			return true;
		last = now;
	}
	return false;
}

/** How often a control is looked at after the keyboard went (`stillAfterKeyboard`). */
const KEYBOARD_LOOK = 200;

/**
 * Waits after the keyboard went, up to SETTLE_LIMIT ms, until the marked control and the page view have
 * stood still for SETTLE ms, looked at every KEYBOARD_LOOK ms. A page can lay itself out again once the
 * keyboard has gone, later than its window grows. Says whether it stood still, after how long, and when
 * the control last moved (ms after the start): a control that keeps moving still fails where it is pressed.
 */
export async function stillAfterKeyboard(
	target: () => Promise<Placed | null>,
	sleep: (ms: number) => Promise<unknown>,
	clock: () => number = Date.now
): Promise<{ still: boolean; ms: number; moved?: number }> {
	const start = clock();
	let last = await target();
	let since = start;
	let moved: number | undefined;
	while (clock() - start < SETTLE_LIMIT) {
		await sleep(KEYBOARD_LOOK);
		const now = await target();
		const at = clock();
		const same =
			!!last && !!now && Math.abs(now.rect.x - last.rect.x) <= 1 && Math.abs(now.rect.y - last.rect.y) <= 1 && !viewMoved(last.viewport, now.viewport);
		if (!same) {
			last = now;
			since = at;
			moved = at - start;
		} else if (at - since >= SETTLE) return { still: true, ms: at - start, moved };
	}
	return { still: false, ms: clock() - start, moved };
}

/** Whether a control stands where it stood, in a page view that did not move. */
const samePlace = (a: Placed, b: Placed | null) =>
	!!b && Math.abs(b.rect.x - a.rect.x) <= 1 && Math.abs(b.rect.y - a.rect.y) <= 1 && !viewMoved(a.viewport, b.viewport);

/**
 * A second picture where the first showed part of a set (`covered`): Firefox on the API 31 and 32
 * emulators left small changes off the screen, the upper marks on a sign-in field and button in full
 * view with nothing over them (first wave, run 51976516744, its films). The marks are drawn again in a
 * layer of their own (`redraw`) and looked for once more, only where the control stood still and in its
 * place up to the second picture; else the first picture stands. `judge` is the same for both: a real
 * cover shows in the second as in the first. Undefined where there is nothing to look at again.
 *
 * The same where the first look ended on one picture without a mark that never changed (`frozen`, how long):
 * Android 15's screenshots stayed at the page before the marks for 11 s while the device's own film shows
 * them on the dialog's button all along (android-35-phone-chrome-2, CI run 52878852159).
 */
export async function redrawPartlySeen<Seen extends { markers: Markers }>(
	first: Markers,
	before: Placed,
	look: { target: () => Promise<Placed | null>; redraw: () => Promise<Seen> },
	frozen?: number
): Promise<{ seen?: Seen; note: string } | undefined> {
	const still = 'missing' in first && frozen !== undefined;
	if (!('covered' in first) && !still) return undefined;
	const why = 'covered' in first ? `${first.seen} of the 3 marker colours seen` : `no marker, and the same picture for ${Math.round(frozen! / 1000)} s`;
	if (!samePlace(before, await look.target())) return { note: `${why}; not drawn again: the control moved` };
	const seen = await look.redraw();
	if (!samePlace(before, await look.target())) return { note: `${why}; drawn again, the control moved meanwhile: the first picture stands` };
	return { seen, note: `${why}; drawn again in a layer of their own: ${'found' in seen.markers ? 'a whole set' : explainMarkers(seen.markers)}` };
}

/** The time between two looks at a dialog that is open and not drawn, and how long it may stay so. */
const UNSEEN_LOOK = 200;
const UNSEEN_LIMIT = 5000;

/**
 * Whether what keeps a control from a press (`unseen`) is the dialog around it, open and still at opacity
 * 0, or nothing any more: drawn between the look that missed it and the question why.
 */
export const notDrawnYet = (why: string) => /\bopacity 0 on dialog\b|: pressable now\b/.test(why);

/**
 * Looks again, up to UNSEEN_LIMIT ms, at a control whose dialog is open and still at opacity 0. Firefox
 * draws no frames while the keyboard comes up, and the page's clock stands still with them: a dialog that
 * opens with the cursor in a field stayed at the start of its fade for up to 1.9 s (37 openings on a closed
 * foldable, API 36, run 51942641034). Chrome can be as late on a slow emulator: 2.5 s after the press neither
 * the dialog nor the pressed choice under it was drawn (a foldable, API 36, run 52878852159). One that stays
 * unseen for longer fails. Returns the last look, and how long the dialog was seen to stay unseen.
 */
export async function untilDrawn<Look extends { why: string }>(
	first: Look,
	look: () => Promise<Look>,
	sleep: (ms: number) => Promise<unknown>,
	clock: () => number = Date.now
): Promise<{ last: Look; ms: number }> {
	const start = clock();
	let last = first;
	while (notDrawnYet(last.why) && clock() - start < UNSEEN_LIMIT) {
		await sleep(UNSEEN_LOOK);
		last = await look();
	}
	return { last, ms: clock() - start };
}

/**
 * How far each channel may be from a marker's colour. Screens draw the markers exactly, but the
 * blob's edge blends with what is around it at a fractional pixel ratio; the core stays within this.
 */
const TOLERANCE = 20;
/**
 * How bright a marker must still be. Firefox for iOS with its toolbar at the top throws its shadow over the
 * page's first points: white shows as 223 of 255 at the toolbar, 234 ten points under it, 250 at 26 (iOS
 * 26.5, another Mac, 29 Dec 2026). The upper mark of the search button there was half lost, and the button
 * taken for partly covered. Darker than this, something lies over it.
 */
const LEAST_BRIGHT = 217;
/** The top and bottom blobs must each have at least this share of the largest blob's pixels. */
const WHOLE = 0.6;

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const COLOURS = MARKERS.map(channels);
const LINE_COLOUR = channels(LINE);
/** How many pixels of the line `paint` draws must show one under the other: no icon's edge is taken for it. */
const LINE_LEAST = 24;

interface Blob {
	colour: number;
	x: number;
	y: number;
	count: number;
	width: number;
	height: number;
}

interface Box {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

/**
 * Searches a PNG screenshot for the markers. `near` narrows the search to a box around the predicted
 * point first, then the whole screen. Only the box searched is classified, so the first look costs
 * little beyond decoding the PNG.
 */
export function findMarkers(png: Buffer, near?: { at: Point; radius: number }): Markers {
	return findIn(PNG.sync.read(png), near);
}

/**
 * The same search, and whether the screenshot shows the page the marks were drawn in: any mark says
 * so, and where none shows, the line `paint` draws in the same frame (`caughtUp`).
 */
export function look(png: Buffer, near?: { at: Point; radius: number }): Seen {
	const image = PNG.sync.read(png);
	const markers = findIn(image, near);
	return { markers, current: !('missing' in markers) || caughtUp(image) };
}

/** Whether the line `paint` draws with the marks shows anywhere: enough of its pixels one under the other. */
function caughtUp({ data, width, height }: PNG): boolean {
	for (let x = 0; x < width; x++)
		for (let y = 0, run = 0; y < height; y++) {
			const i = 4 * (y * width + x);
			run = like(data, i, litAt(data, i), LINE_COLOUR) ? run + 1 : 0;
			if (run === LINE_LEAST) return true;
		}
	return false;
}

function findIn(image: PNG, near?: { at: Point; radius: number }): Markers {
	if (near) {
		const box = around(near, image);
		if (box) {
			const local = judge(blobs(image, box), image);
			// The prediction tells two copies apart: one whole set where the control should be wins.
			if ('found' in local) return local;
		}
	}
	return judge(blobs(image, { left: 0, top: 0, right: image.width, bottom: image.height }), image);
}

/** Where each marker colour shows in a PNG screenshot, the larger blobs first: colour, middle, pixels. */
export function markerBlobs(png: Buffer): { colour: number; x: number; y: number; count: number }[] {
	const image = PNG.sync.read(png);
	return blobs(image, { left: 0, top: 0, right: image.width, bottom: image.height })
		.sort((a, b) => b.count - a.count)
		.map(({ colour, x, y, count }) => ({ colour, x, y, count }));
}

/**
 * Whether no marker pixel is left in the screenshot: anywhere, or with `near`, in the box around the
 * place the set was found (the rest of the screen may hold a copy of the control, or the app's own
 * colours, which say nothing about this control's markers).
 */
export function markersGone(png: Buffer, near?: { at: Point; radius: number }): boolean {
	const image = PNG.sync.read(png);
	const box = near ? around(near, image) : { left: 0, top: 0, right: image.width, bottom: image.height };
	return !box || clean(image, box);
}

/** Whether no pixel in the box has a mark's colour. */
function clean({ data, width }: PNG, box: Box): boolean {
	for (let y = box.top; y < box.bottom; y++)
		for (let x = box.left; x < box.right; x++) if (colourAt(data, 4 * (y * width + x)) >= 0) return false;
	return true;
}

/**
 * The least a mark left on a phone's screen is wide, high and filled: drawn it is some 30 by 18 of its pixels,
 * all of its colour (page `paint`). The rim of Safari's glass is a line of 1 to 3 pixels.
 */
const LEFT = { side: 5, filled: 0.6 };

/**
 * Whether a mark is still on the screen after its control was pressed: any pixel of a mark's colour where the
 * set was (`near`), or a whole mark anywhere, as the page may have scrolled since. Not any such pixel anywhere:
 * the address pill of Safari 26.5 lies over a crimson button once the keys are up, and the rim of its glass is
 * drawn in magenta there (240, 20, 150), at moments within a mark's colour. "Marker pixels are still on the
 * screen" came of it at every phone number typed (three jobs of CI run 52878852159).
 */
export function marksStayed(png: Buffer, near: { at: Point; radius: number }): boolean {
	const image = PNG.sync.read(png);
	const box = around(near, image);
	if (box && !clean(image, box)) return true;
	return blobs(image, { left: 0, top: 0, right: image.width, bottom: image.height }).some(
		(b) => Math.min(b.width, b.height) >= LEFT.side && b.count >= LEFT.filled * b.width * b.height
	);
}

/** The box `radius` pixels around a point, cut to the image; null when nothing of it is on screen. */
function around(near: { at: Point; radius: number }, image: { width: number; height: number }): Box | null {
	const r = Math.max(1, Math.round(near.radius));
	const box = {
		left: clamp(Math.round(near.at.x) - r, 0, image.width),
		top: clamp(Math.round(near.at.y) - r, 0, image.height),
		right: clamp(Math.round(near.at.x) + r + 1, 0, image.width),
		bottom: clamp(Math.round(near.at.y) + r + 1, 0, image.height)
	};
	return box.right > box.left && box.bottom > box.top ? box : null;
}

function clamp(value: number, low: number, high: number) {
	return Math.min(high, Math.max(low, value));
}

/** The marker colour (0, 1, 2) of the pixel at byte offset `i`, or -1. */
function colourAt(data: Buffer, i: number): number {
	const lit = litAt(data, i);
	if (lit) for (let c = 0; c < COLOURS.length; c++) if (like(data, i, lit, COLOURS[c])) return c;
	return -1;
}

/**
 * What the shade over the pixel at byte offset `i` is made up with; 0 for one too dark, or transparent. Each
 * colour looked for has a channel at 255: what the brightest is short of it is shade, over all three alike.
 */
function litAt(data: Buffer, i: number): number {
	const bright = Math.max(data[i], data[i + 1], data[i + 2]);
	return data[i + 3] < 128 || bright < LEAST_BRIGHT ? 0 : 255 / bright;
}

function like(data: Buffer, i: number, lit: number, [r, g, b]: number[]): boolean {
	return (
		Math.abs(data[i] * lit - r) <= TOLERANCE && Math.abs(data[i + 1] * lit - g) <= TOLERANCE && Math.abs(data[i + 2] * lit - b) <= TOLERANCE
	);
}

/** Connected blobs (8 neighbours) of each marker colour inside the box; only the box is classified. */
function blobs(image: PNG, box: Box): Blob[] {
	const w = box.right - box.left,
		h = box.bottom - box.top;
	// One byte per pixel of the box: 0 for none, 1 + the marker colour otherwise.
	const mask = new Uint8Array(w * h);
	for (let y = 0; y < h; y++)
		for (let x = 0; x < w; x++) mask[y * w + x] = colourAt(image.data, 4 * ((y + box.top) * image.width + x + box.left)) + 1;
	const found: Blob[] = [];
	const stack: number[] = [];
	for (let start = 0; start < mask.length; start++) {
		const colour = mask[start];
		if (!colour) continue;
		mask[start] = 0;
		stack.push(start);
		let count = 0,
			sx = 0,
			sy = 0,
			left = w,
			right = -1,
			top = h,
			bottom = -1;
		while (stack.length) {
			const p = stack.pop()!;
			const px = p % w,
				py = (p - px) / w;
			count++;
			sx += px;
			sy += py;
			if (px < left) left = px;
			if (px > right) right = px;
			if (py < top) top = py;
			if (py > bottom) bottom = py;
			for (let dy = -1; dy <= 1; dy++)
				for (let dx = -1; dx <= 1; dx++) {
					const nx = px + dx,
						ny = py + dy;
					if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
					const q = ny * w + nx;
					if (mask[q] === colour) {
						mask[q] = 0;
						stack.push(q);
					}
				}
		}
		found.push({
			colour: colour - 1,
			x: box.left + sx / count,
			y: box.top + sy / count,
			count,
			width: right - left + 1,
			height: bottom - top + 1
		});
	}
	return found;
}

/** Whole sets among the blobs, and what that means for the tap. */
function judge(found: Blob[], image: PNG): Markers {
	if (!found.length) return { missing: true, screen: { width: image.width, height: image.height } };
	const [tops, middles, bottoms] = [0, 1, 2].map((c) => found.filter((b) => b.colour === c));
	const sets: Blob[] = [];
	for (const middle of middles) {
		let best: { top: Blob; bottom: Blob; error: number } | undefined;
		for (const top of tops) {
			if (top.y >= middle.y || !column(top, middle)) continue;
			for (const bottom of bottoms) {
				if (bottom.y <= middle.y || !column(bottom, middle)) continue;
				const span = bottom.y - top.y;
				const error = Math.abs((top.y + bottom.y) / 2 - middle.y);
				// Evenly spaced: the middle within a sixth of the span (and a few pixels) of halfway.
				if (error > Math.max(3, span / 6)) continue;
				if (!best || error < best.error) best = { top, bottom, error };
			}
		}
		if (!best) continue;
		const largest = Math.max(best.top.count, middle.count, best.bottom.count);
		if ([best.top, middle, best.bottom].every((b) => b.count >= WHOLE * largest)) sets.push(middle);
	}
	if (sets.length === 1) return { found: { x: Math.round(sets[0].x), y: Math.round(sets[0].y) } };
	if (sets.length > 1) return { ambiguous: true, count: sets.length };
	return { covered: true, seen: new Set(found.map((b) => b.colour)).size };
}

/** Whether two blobs are in one column: their middles closer than either is wide, and a few pixels. */
function column(a: Blob, b: Blob) {
	return Math.abs(a.x - b.x) <= Math.max(3, Math.max(a.width, b.width) * 0.6);
}
