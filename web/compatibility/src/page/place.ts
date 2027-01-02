// Where a control can be marked and pressed: what of it shows, and which of its points a finger reaches (seek.ts, marks.ts).
import type { Band } from './contract.ts';
import { belongs, frameOffset, popped, styleOf, viewport } from './dom.ts';

/** Elements that hold no marks of their own: the marks go in their parent, over their box. */
export const FIELDS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'IMG', 'CANVAS', 'VIDEO', 'IFRAME', 'OBJECT', 'EMBED']);

/** Where `paint` puts the column of marks, across the control: its middle first, else a quarter in. */
const COLUMNS = [0.5, 0.25, 0.75];

/** The band of the window the screen showed (`paint`), on the marked control, for `aimed`. */
export const BAND = 'data-ci-band';

/**
 * The part of the window that shows, top and bottom in the control's own document: the band the screen
 * gave `paint`, else the page's visual viewport.
 */
function shown(control: HTMLElement): Band {
	const at = frameOffset(control).y;
	const band = control.getAttribute(BAND)?.split(',').map(Number);
	if (band?.length === 2 && band.every(Number.isFinite)) return [band[0] - at, band[1] - at];
	const visual = viewport().visual;
	return [visual.offsetTop - at, visual.offsetTop - at + visual.height];
}

/** Whether the element is the one its document shows in full screen. */
function fullScreen(e: Element) {
	const doc = e.ownerDocument as Document & { webkitFullscreenElement?: Element | null };
	return e === (doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null);
}

/**
 * The boxes that clip an element's height, inside to outside: none past the dialog or popover it is
 * in, drawn in the top layer where nothing around it clips, and never the page's own `html` (nor `body`
 * where the window takes its overflow), whose clip is the window. The app locks the page behind a
 * dialog with `overflow: hidden` on `html`: taken for a clip, an `html` no taller than the window and
 * scrolled up with the page ended above the control, and the marks were drawn off it. A press on
 * "Apri corso" went 27 to 46 px too high, one on a menu's last row 200 (rented Mac, iOS 26.5 turned,
 * 25 Dec 2026). Nor past the full-screen element, in the top layer too: a player's stage in full screen
 * was clipped to a box of the page behind it, and the marks of its exit button were drawn 133 px above
 * it, on the video (Chrome on Android 36, turned, CI run 51897845728).
 */
function clippers(e: Element): Element[] {
	const boxes: Element[] = [];
	if (fullScreen(e)) return boxes;
	const { body, documentElement } = e.ownerDocument;
	for (let p = e.parentElement; p && p !== documentElement; p = p.parentElement) {
		if (p === body && styleOf(documentElement).overflow === 'visible') break;
		if (styleOf(p).overflowY !== 'visible') boxes.push(p);
		// A modal dialog is fixed; one shown with `show()` stays where it is, and what clips it still does.
		if (popped(p) || (p.matches('dialog[open]') && styleOf(p).position === 'fixed') || fullScreen(p)) break;
	}
	return boxes;
}

/**
 * The least height of a tall control's free stretch its marks may go into: three marks of 12 px, at least 8 px
 * apart (`markPoints`), so more than the suite's least target size of 24 px.
 */
const FREE_LEAST = 28;

/**
 * The longest stretch from `top` to `bottom` of the column at `x` in which the page's hit test meets the
 * control, tried every 2 px; undefined where it meets it nowhere.
 */
function freeStretch(control: HTMLElement, x: number, top: number, bottom: number): [number, number] | undefined {
	let best: [number, number] | undefined;
	let start: number | undefined;
	for (let y = top + 1; y <= bottom - 1; y += 2) {
		const mine = belongs(hitAt(control.ownerDocument, x, y), control);
		if (mine && start === undefined) start = y;
		if ((!mine || y + 2 > bottom - 1) && start !== undefined) {
			const end = mine ? y : y - 2;
			if (!best || end - start > best[1] - best[0]) best = [start, end];
			start = undefined;
		}
	}
	return best;
}

/**
 * Where `paint` puts the three marks in `control` with its column `column` across: the window's points,
 * in its document's own coordinates. A tall control, or one partly hidden, is marked around the middle
 * of what of it shows; a mark on a cut edge is only half there.
 */
export function markPoints(control: HTMLElement, column: number, whole = false) {
	const field = FIELDS.has(control.tagName);
	const box = control.getBoundingClientRect();
	// What of the control shows: the boxes that clip it (a timeline that scrolls) and the visible part
	// of the window (an open keyboard, a control half out of it). A mark outside it is not drawn.
	let seen = [box.top, box.bottom];
	for (const p of clippers(control)) {
		const r = p.getBoundingClientRect();
		seen = [Math.max(seen[0], r.top), Math.min(seen[1], r.bottom)];
	}
	// In a frame's coordinates where the control is in one. `whole`: the window's visible part is the
	// screen's to say, not the page's (iOS 15 gives it a wrong offset with the keyboard up, and marks
	// cut to it were drawn outside the control, where the screen showed none: CI run 51411820906).
	// With a band from `paint`, the screen's word on that part instead (CI run 51320866412, iOS 15.5: a
	// search result half under the keys, its marks cut to the wrong part and drawn where none showed).
	if (!whole) {
		const [top, bottom] = shown(control);
		seen = [Math.max(seen[0], top), Math.min(seen[1], bottom)];
	}
	const tall = !field && box.height > 88;
	// A tall control part of which a fixed part of the page lies over (a lesson's card under the week's round
	// button and its tab bar, 37.0-phone-customtabs-1, CI run 51884384110): its marks go in the longest stretch
	// of its column that the page's hit test gives to it, where a finger presses it, if that stretch is at
	// least FREE_LEAST high. A smaller one, or none, leaves the marks where they were: the screen then shows
	// the control covered, and the press fails. Not with `whole` (iOS 15's keys): there the screen says.
	if (tall && !whole) {
		const x = box.left + box.width * column;
		const free = freeStretch(control, x, seen[0], seen[1]);
		if (free && free[1] - free[0] >= FREE_LEAST && (free[0] > seen[0] + 3 || free[1] < seen[1] - 3)) seen = free;
	}
	const partly = seen[0] > box.top + 0.5 || seen[1] < box.bottom - 0.5;
	const middle = (seen[0] + seen[1]) / 2 - box.top;
	const spread = Math.max(8, Math.min(22, (seen[1] - seen[0]) / 2 - 10));
	const offsets = tall || partly ? [middle - spread, middle, middle + spread] : [4, box.height / 2, box.height - 4];
	const x = box.left + box.width * (field ? 0.5 : column);
	return { field, box, tall, partly, offsets, points: offsets.map((offset) => [x, box.top + offset] as const) };
}

/** What a point hits in a document, down through open shadow roots. */
export function hitAt(doc: Document, x: number, y: number): Element | null {
	let hit = doc.elementFromPoint(x, y);
	while (hit?.shadowRoot) {
		const inner = hit.shadowRoot.elementFromPoint(x, y);
		if (!inner || inner === hit) break;
		hit = inner;
	}
	return hit;
}

/**
 * Whether a point of the control's document is in the visual viewport: what the screen shows. Firefox
 * on Android hit-tests points below it too (as far down as its toolbar could slide away), so a point
 * the page answers for may still be off the screen.
 */
export function inView(control: HTMLElement, x: number, y: number) {
	const visual = viewport().visual;
	const left = visual.offsetLeft - frameOffset(control).x;
	const [top, bottom] = shown(control);
	return x >= left && x < left + visual.width && y >= top && y < bottom;
}

/**
 * Whether a point is in what the boxes around the control leave of its height. What the page meets
 * there does not say: past a sheet's lower edge it is the sheet, which holds the control and so counts
 * as the control's own (dom `hits`). A button one pixel of which showed above that edge was taken for
 * one in reach and never scrolled to (rented Mac, iOS 26.5, a phone on its side, 25 Dec 2026).
 */
function unclipped(control: HTMLElement, y: number) {
	return clippers(control).every((p) => {
		const r = p.getBoundingClientRect();
		return y >= r.top && y <= r.bottom;
	});
}

/** What a finger at a point of the control's document meets: the control, inside it, or its label. */
function reaches(control: HTMLElement, x: number, y: number) {
	return inView(control, x, y) && unclipped(control, y) && belongs(hitAt(control.ownerDocument, x, y), control);
}

/**
 * Whether a finger reaches the control at each mark of a column, over all of the mark's height (`paint`: 12
 * px in a tall control, 6 in another). Asked for its middle alone, a row whose last 3 px were under the tab
 * bar was left there, and the mark drawn over them was seen cut (a foldable, Firefox on Android 14, CI run
 * 52878852159).
 */
function clearAt(control: HTMLElement, column: number) {
	const { points, tall } = markPoints(control, column);
	const half = tall ? 5.5 : 2.5;
	return points.every(([x, y]) => reaches(control, x, y - half) && reaches(control, x, y) && reaches(control, x, y + half));
}

/**
 * Whether a finger at the control's middle reaches it: inside the window, a pixel to spare, and the control's own.
 * On a window 390.4 px high at 125% a field's middle at 390.1 was in view, and its press, at 390, met nothing: the
 * screen's own pixels had ended there (Firefox 125 on Windows, CI run 52909872263).
 */
export function middleReached(control: HTMLElement) {
	const r = control.getBoundingClientRect();
	const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
	return reaches(control, x, y) && inView(control, x + 1, y + 1);
}

/**
 * The first column the control can be pressed in, as things stand: one whose three marks a finger
 * reaches (a person taps the part of a card a floating button leaves free). Undefined when none.
 */
export function reachableColumn(control: HTMLElement) {
	return (FIELDS.has(control.tagName) ? [0.5] : COLUMNS).find((column) => clearAt(control, column));
}

/**
 * The figures behind a point that meets nothing, in the window's CSS pixels: the point, the control's
 * edges, the window, and the visible part the browser reports. Firefox once reported a visible part
 * past its window, the keyboard just gone (android-34-phone-firefox-2: the app's `--vv-top` 393 px on
 * a screen 393 px high), where the screen showed the field whole.
 */
export function figures(control: HTMLElement, x: number, y: number) {
	const at = frameOffset(control);
	const box = control.getBoundingClientRect();
	const vv = window.visualViewport;
	const n = (value: number) => String(Math.round(value));
	const seen = vv
		? `the visible part ${n(vv.width)}x${n(vv.height)} at ${n(vv.offsetLeft)},${n(vv.offsetTop)} (page top ${n(vv.pageTop)})`
		: 'no visual viewport';
	return (
		`point ${n(x + at.x)},${n(y + at.y)}; the control ${n(box.top + at.y)} to ${n(box.bottom + at.y)}; ` +
		`the window ${innerWidth}x${innerHeight}; ${seen}; scrolled ${n(scrollY)}`
	);
}

export const rounded = (r: DOMRect) => [r.left, r.top, r.width, r.height].map(Math.round).join(',');
