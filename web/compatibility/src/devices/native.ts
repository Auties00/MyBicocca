// Native taps on phones: the page paints three marker pixels (MARKERS in src/page/contract.ts) on
// the control; these find them in a screenshot, so a tap goes where the control is drawn, not where
// the layout says it should be.
// The search itself is in picture/markers.ts.
import { PNG } from 'pngjs';
import type { Rect, Viewport } from '../page/contract.ts';
import type { Point } from './device.ts';
import * as search from './picture/markers.ts';
import { clamp, explainMarkers, type Markers } from './picture/markers.ts';

export { explainMarkers, type Markers, type Seen } from './picture/markers.ts';

/** The searches of picture/markers.ts in a PNG, decoded here and now: for Android's worker, which has nothing else to do meanwhile. */
type Near = { at: Point; radius: number };
export const findMarkers = (png: Buffer, near?: Near) => search.findMarkers(PNG.sync.read(png), near);
export const look = (png: Buffer, near?: Near) => search.look(PNG.sync.read(png), near);
export const markersGone = (png: Buffer, near?: Near) => search.markersGone(PNG.sync.read(png), near);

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
	const still = first.kind === 'missing' && frozen !== undefined;
	if (first.kind !== 'covered' && !still) return undefined;
	const why = first.kind === 'covered' ? `${first.seen} of the 3 marker colours seen` : `no marker, and the same picture for ${Math.round(frozen! / 1000)} s`;
	if (!samePlace(before, await look.target())) return { note: `${why}; not drawn again: the control moved` };
	const seen = await look.redraw();
	if (!samePlace(before, await look.target())) return { note: `${why}; drawn again, the control moved meanwhile: the first picture stands` };
	return { seen, note: `${why}; drawn again in a layer of their own: ${seen.markers.kind === 'found' ? 'a whole set' : explainMarkers(seen.markers)}` };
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
