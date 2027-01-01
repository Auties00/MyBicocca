// Finding the control a step is about, as a person would, and marking it for native taps.
import { LINE, MARKERS, TARGET, type Band, type Rect, type Sought, type Viewport, type Within } from './contract.ts';
import { belongs, describe, documents, frameOffset, frames, popped, pressedFor, reveal, scrollWindow, styleOf, viewport, type Control } from './dom.ts';
import { desktopSite } from './audit.ts';
import { markSize, screenPerCss } from './markSize.ts';

/** The attribute on the marks `paint` draws. */
export const MARKER = 'data-ci-marker';
/** Where `paint` keeps the style attribute of the element it changed, for `erase`. */
const KEPT = 'data-ci-style';
/** Elements that hold no marks of their own: the marks go in their parent, over their box. */
const FIELDS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'IMG', 'CANVAS', 'VIDEO', 'IFRAME', 'OBJECT', 'EMBED']);
/** Where `paint` puts the column of marks, across the control: its middle first, else a quarter in. */
const COLUMNS = [0.5, 0.25, 0.75];
/** Whether the engine is Firefox's own: the others, Firefox on iOS among them, say "like Gecko". */
const FIREFOX = /\bGecko\//.test(navigator.userAgent);
/** The column `paint` chose, on the marked control, for `aimed`. */
const COLUMN = 'data-ci-column';
/** How far down the control `paint` drew its middle mark, where the press goes (`aimed`). */
const DOWN = 'data-ci-down';
/** The band of the window the screen showed (`paint`), on the marked control, for `aimed`. */
const BAND = 'data-ci-band';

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
function markPoints(control: HTMLElement, column: number, whole = false) {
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
function hitAt(doc: Document, x: number, y: number): Element | null {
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
function inView(control: HTMLElement, x: number, y: number) {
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
function middleReached(control: HTMLElement) {
	const r = control.getBoundingClientRect();
	const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
	return reaches(control, x, y) && inView(control, x + 1, y + 1);
}

/**
 * The first column the control can be pressed in, as things stand: one whose three marks a finger
 * reaches (a person taps the part of a card a floating button leaves free). Undefined when none.
 */
function reachableColumn(control: HTMLElement) {
	return (FIELDS.has(control.tagName) ? [0.5] : COLUMNS).find((column) => clearAt(control, column));
}

/**
 * The figures behind a point that meets nothing, in the window's CSS pixels: the point, the control's
 * edges, the window, and the visible part the browser reports. Firefox once reported a visible part
 * past its window, the keyboard just gone (android-34-phone-firefox-2: the app's `--vv-top` 393 px on
 * a screen 393 px high), where the screen showed the field whole.
 */
function figures(control: HTMLElement, x: number, y: number) {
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

/**
 * What the page says a finger meets where the marked control is to be pressed (the middle mark of
 * the column `paint` chose): null when it is the control, inside it, or its label; else what it is.
 * Next to the marks, which prove what is drawn, this is the page's own word on who takes the tap.
 * Where it meets nothing, the figures that say why come with it.
 */
export function aimed(): string | null {
	const control = marked();
	if (!control) return 'nothing marked';
	const column = Number(control.getAttribute(COLUMN) ?? '0.5');
	// Where `paint` drew the middle mark, which the press goes to: not worked out afresh, so a bar that has come
	// over that point since is met there.
	const middle = markPoints(control, column).points[1];
	const down = control.getAttribute(DOWN);
	const [x, y] = down === null ? middle : [middle[0], control.getBoundingClientRect().top + Number(down)];
	if (!inView(control, x, y)) return `nothing: the point is off the screen (${figures(control, x, y)})`;
	const hit = hitAt(control.ownerDocument, x, y);
	if (belongs(hit, control)) return null;
	if (!hit) return `nothing (outside the window: ${figures(control, x, y)})`;
	// With the figures and what lies there top down, so a failure names the point and not only what took it
	// (a full-screen player's exit button, Chrome 36 in CI run 51889561023: a press at the button's middle
	// met the button, and the check met the surface under it).
	const stack = control.ownerDocument
		.elementsFromPoint(x, y)
		.slice(0, 5)
		.map((e) => `${describe(e)} (pe ${styleOf(e).pointerEvents})`)
		.join(' > ');
	return `${describe(hit)} (${figures(control, x, y)}; column ${column}, the control's box ${rounded(control.getBoundingClientRect())}; there: ${stack})`;
}

const rounded = (r: DOMRect) => [r.left, r.top, r.width, r.height].map(Math.round).join(',');

/**
 * The text of the app's toast that keeps a finger from the control `seek` marked, or null. Null too
 * when nothing is marked, when the control is in a toast (its own buttons) or in a frame, and when a
 * finger can press it as things stand (its middle and a column of its marks reached: a toast over a
 * corner leaves it pressable). Then a drawn, not faded-out `.toaster .toast` (ToastHost) over its box
 * is named.
 */
export function toastOver(): string | null {
	const control = marked();
	if (!control || control.ownerDocument !== document || control.closest('.toaster')) return null;
	if (middleReached(control) && reachableColumn(control) !== undefined) return null;
	const box = control.getBoundingClientRect();
	for (const toast of document.querySelectorAll<HTMLElement>('.toaster .toast')) {
		const over = toast.getBoundingClientRect();
		const style = getComputedStyle(toast);
		if (!over.width || !over.height || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
		if (over.left < box.right && over.right > box.left && over.top < box.bottom && over.bottom > box.top)
			return (toast.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
	}
	return null;
}

/**
 * Gives the focus to a control in one of the app's messages, which stay up as long as one of theirs has
 * it (ToastHost). What that message says, or null where there is no such control or it took no focus.
 */
export function holdToast(css: string): string | null {
	const control = [...document.querySelectorAll<HTMLElement>(css)].find((e) => e.closest('.toaster .toast'));
	control?.focus({ preventScroll: true });
	if (!control || document.activeElement !== control) return null;
	return (control.closest('.toast')!.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
}

/** The message `keepToast` waits for, or keeps up: what it says, and since when. */
let kept: { timer: number; said?: string; since: number; button?: HTMLElement } | undefined;

/**
 * From before the press that brings one of the app's messages until `letToastGo`: the message with `text` is kept
 * up as `holdToast` does, from the moment it stands there, since a slow machine may look at the page again only
 * after the message's 5 s. Only its time stops: one the app never shows is never there, and one it takes away goes.
 * Given back where something else took the focus, as a closing dialog does.
 */
export function keepToast(text: string): void {
	letToastGo();
	const now: NonNullable<typeof kept> = { timer: 0, since: 0 };
	const look = () => {
		if (now.button?.isConnected && document.activeElement === now.button) return;
		for (const toast of document.querySelectorAll<HTMLElement>('.toaster .toast')) {
			const said = (toast.textContent ?? '').replace(/\s+/g, ' ').trim();
			if (!said.includes(text) || !toast.getClientRects().length) continue;
			for (const button of toast.querySelectorAll<HTMLElement>('button')) {
				button.focus({ preventScroll: true });
				if (document.activeElement !== button) continue;
				now.button = button;
				now.said ??= said.slice(0, 80);
				now.since ||= performance.now();
				return;
			}
		}
	};
	now.timer = window.setInterval(look, 100);
	kept = now;
}

/**
 * Ends `keepToast`: what the message says and for how long it was kept up, in ms; null where none was. Its time
 * runs on from there, but for `stay`: then it keeps the focus, for a press of its own button that comes next.
 */
export function letToastGo(stay = false): { said: string; ms: number } | null {
	if (!kept) return null;
	const { timer, said, since, button } = kept;
	clearInterval(timer);
	kept = undefined;
	if (!stay && button && document.activeElement === button) button.blur();
	return said === undefined ? null : { said, ms: Math.round(performance.now() - since) };
}

/** The control `seek` marked, if it is still in the document or one of its frames. */
export function marked() {
	for (const doc of documents()) {
		const found = doc.querySelector<HTMLElement>('[' + TARGET + ']');
		if (found) return found;
	}
	return null;
}

/** Whether a popover is shown where the browser knows `:popover-open`. */
function openPopover(e: Element) {
	try {
		return e.matches(':popover-open') && CSS.supports('selector(:popover-open)');
	} catch {
		// An older browser: the selector itself is an error.
		return false;
	}
}

/**
 * The least a box measures to count as one: a pixel, less what laying it out rounds away. Chrome lays a
 * page out in 64ths of a screen pixel, so at a pixel ratio of 2.4 a 1 px box is 153 of them and
 * measures 0.9961 px: the phones' visually hidden page title was "missing" on every phone page at 384
 * dpi (android-29-phone-chrome-1, 33 and 37.0-phone-chrome-1 in CI; measured on the API 34 emulator at
 * 720x1280 and 384 dpi, Chrome 159, 25 Dec 2026), and found at 300 and 320 dpi. The rounding takes
 * less than a 64th of a screen pixel, at a pixel ratio of 1 or more less than a 64th of a CSS pixel.
 */
const LEAST_BOX = 1 - 1 / 32;

/**
 * What keeps a person from pressing this element, or nothing when it (or the label of a field the
 * design draws itself) can be seen and reached.
 */
function unpressable(e: Control): string | undefined {
	const target = pressedFor(e);
	const box = target.getBoundingClientRect();
	if (e !== document.documentElement && (box.width < LEAST_BOX || box.height < LEAST_BOX))
		// To three decimals, with where it lies and the page's pixel ratio and zoom.
		return `no box (${+box.width.toFixed(3)}x${+box.height.toFixed(3)} at ${+box.left.toFixed(3)},${+box.top.toFixed(3)}; devicePixelRatio ${devicePixelRatio}, scale ${+(window.visualViewport?.scale ?? 1).toFixed(3)}, ${innerWidth} wide laid out, ${+(window.visualViewport?.width ?? innerWidth).toFixed(1)} shown)`;
	const visibility = styleOf(target).visibility;
	if (visibility !== 'visible') return 'visibility ' + visibility;
	const inert = target.closest('[inert]');
	if (inert) return 'inert in ' + describe(inert);
	// A bar that fades in later holds a second, invisible copy of some controls.
	if (styleOf(target).pointerEvents === 'none') return 'pointer-events none';
	// Whether a box between the control and the element reached scrolls: what it holds can be
	// scrolled into view, inside a fixed dialog too.
	let scroller = false;
	for (let p: HTMLElement | null = target; p; p = p.parentElement) {
		const style = styleOf(p);
		// Firefox paints an open popover and goes on reporting the opacity it faded in from. Everywhere
		// else the report is what tells a menu that opened invisible: Safari 26.0 cancelled the fade of
		// the app's menus and left them at 0 (rented Mac, 25 Dec 2026).
		if (style.opacity === '0' && !(FIREFOX && openPopover(p))) return 'opacity 0 on ' + describe(p);
		// A fixed bar waiting outside the window cannot be scrolled to either. A control a fixed
		// dialog's own scrolling took above the window can: its title and close button scroll with
		// the form in a low window (a phone on its side), the dialog itself the box that scrolls
		// (CI run 51320866412, iOS 15.5: the PIN dialog's title, scrolled away for its field).
		const scrolls = p !== target && /auto|scroll/.test(style.overflowY) && p.scrollHeight > p.clientHeight;
		if (style.position === 'fixed' && box.bottom <= 0 && !scroller && !(scrolls && p.getBoundingClientRect().bottom > 0))
			return `above the window in fixed ${describe(p)}`;
		if (scrolls) scroller = true;
	}
	// Inside a collapsed section the boxes remain but nothing is drawn. Before Chrome 105 there is no
	// checkVisibility: what is hidden until found is looked for by hand.
	if (target.checkVisibility && !target.checkVisibility()) return 'not drawn (checkVisibility)';
	const hidden = target.parentElement?.closest('[hidden]');
	if (hidden) return 'hidden in ' + describe(hidden);
	for (let p = target.parentElement; p; p = p.parentElement)
		if (styleOf(p).contentVisibility === 'hidden') return 'content-visibility hidden on ' + describe(p);
	return undefined;
}

/**
 * What a person would press for this element: the element, or the label of a field the design draws
 * itself. Null when nothing of it can be seen or reached.
 */
function pressable(e: Control): HTMLElement | null {
	return unpressable(e) === undefined ? pressedFor(e) : null;
}

/** The documents `within` names (contract.ts: Within). */
function searched(where: Within | undefined): Document[] {
	if (where === 'page') return [document];
	const all = documents();
	if (where === undefined) return all;
	const named = new Set<Element>(document.querySelectorAll(where));
	return all.filter((doc) => {
		const frame = doc.defaultView?.frameElement;
		return !!frame && named.has(frame);
	});
}

/**
 * Finds the control a person would press, and marks it. By default the page's own document is searched
 * first, and a control only a same-origin frame of it holds (a mirrored sign-in page) is found there;
 * `within` narrows that to the page, or to the frames it selects. Busy while a view transition runs.
 */
export function seek(what: { css: string; text?: string; within?: Within }): Sought {
	for (const doc of documents())
		for (const old of doc.querySelectorAll('[' + TARGET + ']')) {
			old.removeAttribute(TARGET);
			old.removeAttribute(COLUMN);
			old.removeAttribute(DOWN);
			old.removeAttribute(BAND);
		}
	if (transitioning()) return 'busy';
	let sought: Sought = 'missing';
	for (const doc of searched(what.within)) {
		sought = seekIn(doc, what);
		if (sought !== 'missing') return sought;
	}
	return sought;
}

/**
 * Why `seek` finds nothing to press for `what` in a document where the selector matches: each match
 * (the first few) and what keeps it from a press. Empty when nothing matches at all.
 */
export function unseen(what: { css: string; text?: string; within?: Within }): string {
	const wanted = what.text?.toLocaleLowerCase();
	const why: string[] = [];
	let matches = 0;
	for (const doc of searched(what.within))
		for (const e of doc.querySelectorAll<Control>(what.css)) {
			const label = (e.getAttribute('aria-label') || '') + ' ' + (e.textContent || '');
			if (wanted && !label.replace(/\s+/g, ' ').toLocaleLowerCase().includes(wanted)) continue;
			matches++;
			if (why.length < 3) why.push(describe(e) + ': ' + (unpressable(e) ?? (e.disabled ? 'disabled' : 'pressable now')));
		}
	return matches ? `${matches} matching, ${why.join('; ')}` : '';
}

/**
 * Whether a finger reaches enough of the element for a press as things stand, by `seek`'s own measure: its middle,
 * and a whole column of marks. A menu over the upper third of a dialog's foot button left its middle free, and the
 * press of it failed at the marks (Chrome on a foldable, CI run 52878852159).
 */
export function inReach(css: string): boolean {
	const target = document.querySelector<HTMLElement>(css);
	return !!target && middleReached(target) && reachableColumn(target) !== undefined;
}

/** How far apart, in CSS px, the places are that `scrolledClear` tries. */
const CLEAR_STEP = 24;

/**
 * Scrolls a control the middle of the window leaves under something that stays (an open menu, drawn over the
 * folder's row it was opened beside: text at 200 %, Firefox on Android 13, CI run 52878852159) to where a finger
 * reaches it, from the top of the window down, as a person does. Back in the middle where no place is clear, or
 * where the page does not carry it (a sheet's, a fixed bar's): the screen then shows it covered.
 */
function scrolledClear(control: HTMLElement, reach: (control: HTMLElement) => boolean): boolean {
	if (control.ownerDocument !== document) return false;
	const start = scrollY;
	const { height } = control.getBoundingClientRect();
	const { offsetTop, height: shows } = viewport().visual;
	for (let to = offsetTop; to + height <= offsetTop + shows; to += CLEAR_STEP) {
		const at = scrollY;
		const { top } = control.getBoundingClientRect();
		scrollWindow({ top: at + top - to });
		if (Math.abs(control.getBoundingClientRect().top - top + (scrollY - at)) > 1) break;
		if (reach(control)) return true;
	}
	scrollWindow({ top: start });
	return false;
}

/**
 * Puts Firefox's two places of one page together, as a finger's touch does, and says so. The keyboard gone, it can
 * go on drawing the page where the visible part stood, and tell the page's scripts of another place until someone
 * touches it: "Usa un distributore" by the page's word under the top bar, on the screen behind it, and the touch
 * moved the page before the click (Firefox 144 on Android 15, 63 to 80 px, CI run 52878852159). Only where all of
 * the page's width and height shows: a page enlarged, or over a keyboard, has two places by right.
 */
export function onePlace(): { scrollY: number; pageTop: number } | null {
	const v = window.visualViewport;
	if (!FIREFOX || !v || v.height < innerHeight - 1 || v.width < innerWidth - 1 || Math.abs(v.pageTop - scrollY) <= 1) return null;
	const was = { scrollY: Math.round(scrollY), pageTop: Math.round(v.pageTop) };
	scrollWindow({ top: v.pageTop });
	return was;
}

/** How long the page's place must stay the same: Firefox corrected it up to 572 ms after a script's scroll. */
const PLACE_STILL = 800;
/** How long that is waited for. */
const PLACE_WAIT = 3000;

/**
 * Waits until Firefox has the page at one place for good, and says where it went meanwhile. At a page's end a
 * script may scroll it further than its toolbar leaves room for: the page then tells of that place, is drawn at
 * another, and goes back to it a moment later, by the toolbar's height (122 to 65 px, 349 to 286, 279 to 205).
 * What was read in between is no longer true: marks and presses were judged by it, and a page that had long stood
 * still "moved before the press" (Firefox 128 to 162 on Android 9 to 15, CI run 53017330283). Only at such an end,
 * or where the two places differ; null where there was nothing to wait for, or nothing moved.
 */
export async function onePlaceStill(): Promise<{ from: number; to: number; ms: number; still: boolean } | null> {
	const v = window.visualViewport;
	if (!FIREFOX || !v || v.height < innerHeight - 1 || v.width < innerWidth - 1) return null;
	const apart = () => Math.abs(v.pageTop - scrollY) > 1;
	const end = document.documentElement.scrollHeight;
	if (!apart() && (scrollY <= 0 || scrollY + Math.max(innerHeight, v.height) < end - 1)) return null;
	const start = performance.now();
	const from = Math.round(scrollY);
	let [told, drawn, since] = [scrollY, v.pageTop, start];
	let moved = apart();
	let now = start;
	while (now - start < PLACE_WAIT && (now - since < PLACE_STILL || apart())) {
		await new Promise((done) => setTimeout(done, 50));
		now = performance.now();
		if (Math.abs(scrollY - told) <= 1 && Math.abs(v.pageTop - drawn) <= 1) continue;
		[told, drawn, since] = [scrollY, v.pageTop, now];
		moved = true;
	}
	return moved ? { from, to: Math.round(scrollY), ms: Math.round(since - start), still: !apart() && now - since >= PLACE_STILL } : null;
}

function seekIn(doc: Document, what: { css: string; text?: string }): Sought {
	// At every look, also for a control in reach: the time a keyboard has had ends with that keyboard.
	const going = keyboardGoing(missingHeight());
	const wanted = what.text?.toLocaleLowerCase();
	const found: HTMLElement[] = [];
	let unavailable: 'disabled' | 'busy' | undefined;
	for (const e of doc.querySelectorAll<Control>(what.css)) {
		const label = (e.getAttribute('aria-label') || '') + ' ' + (e.textContent || '');
		if (wanted && !label.replace(/\s+/g, ' ').toLocaleLowerCase().includes(wanted)) continue;
		const target = pressable(e);
		if (!target) {
			// A sheet sliding away takes no press any more (`inert`), but it is still open, and on the
			// screen. Taken for gone, Back was pressed into its slide: Firefox 162 on Android asked the
			// sheet to close (a `cancel`) and did not go back in the history; pressed once the sheet had
			// closed, it did (measured on the API 34 emulator, 25 Dec 2026).
			if (e.matches('dialog[open][inert]')) unavailable ??= 'busy';
			continue;
		}
		if (e.disabled) {
			unavailable = 'disabled';
			continue;
		}
		// A control busy with what it started (its spinner showing), or in a part of the page still
		// changing (a list of results that the next answers reorder), takes no press until it is done:
		// a person waits for it.
		if (e.closest('[aria-busy="true"]')) {
			unavailable ??= 'busy';
			continue;
		}
		found.push(target);
	}
	if (!found.length) return unavailable ?? 'missing';
	// Some controls have a twin parked out of sight, in a bar that slides in as the page scrolls. A
	// person presses the one in reach, and scrolls only when there is none.
	// In reach: its middle (where a press without marks lands: desktops, a control half out of a low
	// window), and every mark of one of its columns (a control whose middle shows above a floating bar
	// while its lower edge is under it is scrolled clear too).
	const reach = (target: HTMLElement) => middleReached(target) && reachableColumn(target) !== undefined;
	const scrolled = (target: HTMLElement) => {
		reveal(target, 'center', 'nearest');
		return reach(target);
	};
	const within = found.find(reach);
	if (!within && going) return 'busy';
	const one = within || (found.length > 1 && found.find(scrolled)) || found[0];
	// A banner or bar over the only one: a person scrolls it clear first. Only then: a bar that follows
	// the scroll can come over a control scrolled to for nothing.
	if (found.length === 1 && !within && !scrolled(one)) scrolledClear(one, reach);
	one.setAttribute(TARGET, '');
	return 'found';
}

/** Less height than this missing from the window is a toolbar's, more a keyboard's. */
const KEYS_LEAST = 140;
/** How long a keyboard nobody types on may take to go: then it stays, and the control is scrolled to over it. */
const KEYS_GOING = 3000;
/** Since when the window has been short with nobody typing. */
let shortSince: number | undefined;
/** The most height seen, for each width and zoom of the window. */
const tallest = new Map<string, number>();

/**
 * How much of the most height seen at this width and zoom is missing now. Not `innerHeight` less the
 * visible height: Firefox on Android takes the keyboard off both (568 px to 287 each, measured on the
 * API 34 emulator, 26 Dec 2026), as the app's page asks with `interactive-widget=resizes-content`.
 */
function missingHeight(): number {
	const { width, height, scale } = viewport().visual;
	const key = Math.round(width) + '@' + scale.toFixed(2);
	const most = Math.max(height, tallest.get(key) ?? 0);
	tallest.set(key, most);
	return most - height;
}

/**
 * Whether the keyboard is on its way out: the window still short of its height, and no field left to type
 * in. A person sees the page change and waits. Scrolled at once, the onboarding's careers went to their end
 * for a "Continua" that stood under the last of the keyboard, and Firefox drew them elsewhere than it said:
 * the press met a career (Firefox on Android 14, CI runs 51976516744 and 52006833427).
 */
function keyboardGoing(short: number): boolean {
	const at = document.activeElement;
	const typing = at instanceof HTMLElement && at.matches('input, textarea, iframe, [contenteditable="true"]');
	if (typing || short < KEYS_LEAST) {
		shortSince = undefined;
		return false;
	}
	shortSince ??= performance.now();
	return performance.now() - shortSince < KEYS_GOING;
}

/**
 * Whether a view transition is running (a theme revealed as a growing circle): the page under it takes
 * no presses until it ends, as a person sees. Its animations run on `::view-transition` pseudo-elements.
 */
export function transitioning(): boolean {
	try {
		return document
			.getAnimations()
			.some((a) => ((a.effect as KeyframeEffect | null)?.pseudoElement ?? '').startsWith('::view-transition'));
	} catch {
		return false;
	}
}

/** How often the window changed its size so far: one that is back at its old size had another in between. */
let resizes = 0;
// The window's own: a video tells of a picture of another size by an event of the same name.
addEventListener('resize', (event) => void (event.target === window && resizes++), { capture: true, passive: true });

/** The marked control's box, or null while there is none or a view transition covers the page. */
export function target(): { rect: Rect; viewport: Viewport; resizes: number } | null {
	const e = marked();
	if (!e || transitioning()) return null;
	const r = e.getBoundingClientRect();
	const at = frameOffset(e);
	return { rect: { x: r.x + at.x, y: r.y + at.y, width: r.width, height: r.height }, viewport: viewport(), resizes };
}

/**
 * Draws the three marks on the marked control, top to bottom in MARKERS' order, inside the control so
 * that its clipping and the top layer apply to them too. `fresh`: in a layer of their own, for a second
 * look where a screen showed part of a set with nothing known over it (devices/native.ts
 * `redrawPartlySeen`): the same place, clipping and stacking, only composited apart. `line`: with a thin
 * line down the window's left side, drawn in the same frame as the marks: a screenshot that shows it shows
 * the page as it is now (devices/native.ts `caughtUp`). It is part of the marks' box, so nothing else of the
 * page is touched; where a part of the page around the control holds what is fixed (a transform, a
 * filter), it stands down that part's left side.
 */
export async function paint(whole: boolean | Band = false, fresh = false, line = false): Promise<number[]> {
	const control = marked();
	if (!control) throw Error('Nothing is marked: seek a control first');
	erase();
	if (Array.isArray(whole)) control.setAttribute(BAND, whole.join(','));
	else control.removeAttribute(BAND);
	const field = FIELDS.has(control.tagName);
	const holder = field ? control.parentElement : control;
	if (!holder) throw Error('The marked field has no parent to hold the marks');
	// The column a finger reaches, its middle first; where none does, the middle, which the screen
	// then shows covered.
	const column = reachableColumn(control) ?? 0.5;
	control.setAttribute(COLUMN, String(column));
	// Only the attribute is touched, never the style object: Blink writes back an emptied style object
	// as `style=""` after the attribute was removed.
	const own = holder.getAttribute('style') ?? '';
	holder.setAttribute(KEPT, own);
	if (styleOf(holder).position === 'static')
		holder.setAttribute('style', (own.trim() ? own.replace(/;?\s*$/, ';') : '') + 'position:relative');
	// A field holds no marks of its own: they go in its parent, over the field's own box, which in a
	// tall parent is not the parent's middle.
	const { box, tall, partly, offsets: placed } = markPoints(control, column, whole === true);
	// Big enough on the screen at any zoom, inside the control (markSize.ts): a small control's outer two
	// stand as far in as half a mark.
	const view = window.visualViewport;
	const stretch = tall || partly;
	const size = markSize(box, screenPerCss(devicePixelRatio, view?.scale, screen.width, view?.width), {
		tall,
		spread: stretch ? placed[1] - placed[0] : undefined,
		holder: holder.getBoundingClientRect().height,
		column: field ? 0.5 : column
	});
	const offsets = stretch ? placed : [size.inset, box.height / 2, box.height - size.inset];
	control.setAttribute(DOWN, String(offsets[1]));
	const around = holder.getBoundingClientRect();
	const y = (offset: number) =>
		field ? box.top - around.top - holder.clientTop + holder.scrollTop + offset + 'px' : null;
	const left = field
		? box.left - around.left - holder.clientLeft + holder.scrollLeft + box.width / 2 + 'px'
		: column * 100 + '%';
	const css = stretch ? offsets.map((n) => n + 'px') : [size.inset + 'px', '50%', `calc(100% - ${size.inset}px)`];
	const tops = offsets.map((offset, i) => y(offset) ?? css[i]);
	// One box over the control holds the three. Marks put in the control one by one were drawn under the
	// sticky, opaque part of a day card by Safari 26.5, whatever their z-index, though nothing covers
	// the card there; in a box they are not (rented Mac, 25 Dec 2026). What covers the control covers it.
	const sheet = holder.ownerDocument.createElement('span');
	sheet.setAttribute(MARKER, '');
	sheet.setAttribute('aria-hidden', 'true');
	sheet.style.cssText =
		'display:block;position:absolute;top:0;right:0;bottom:0;left:0;z-index:2147483647;pointer-events:none;margin:0;padding:0;border:0;opacity:1;filter:none' +
		(fresh ? ';will-change:transform;transform:translateZ(0)' : '');
	MARKERS.forEach((color, i) => {
		const mark = holder.ownerDocument.createElement('span');
		mark.setAttribute(MARKER, '');
		mark.style.cssText =
			'display:block;position:absolute;pointer-events:none;margin:0;padding:0;' +
			'border:0;opacity:1;filter:none;transform:translate(-50%,-50%);width:' +
			size.width +
			'px;left:' +
			left +
			// Well inside a tall card a hairline across it (the time now) takes too little to matter.
			';height:' +
			(size.usual ? (tall ? '12px' : 'min(6px,18%)') : size.height + 'px') +
			';top:' +
			tops[i] +
			';background:' +
			color;
		sheet.appendChild(mark);
	});
	const marks = [...sheet.children];
	if (line) {
		const edge = holder.ownerDocument.createElement('span');
		edge.setAttribute(MARKER, '');
		edge.style.cssText =
			'display:block;position:fixed;top:0;bottom:0;left:0;width:3px;pointer-events:none;margin:0;padding:0;border:0;opacity:1;filter:none;background:' + LINE;
		sheet.appendChild(edge);
	}
	holder.appendChild(sheet);
	await frames(2);
	const down = frameOffset(control).y;
	return marks.map((mark) => {
		const r = mark.getBoundingClientRect();
		return down + r.top + r.height / 2;
	});
}

/**
 * Scrolls the marked control up, where the page or a box around it can still scroll, until its foot stands
 * `edge` CSS px above the bottom of what shows: Android's gesture handle lies over the foot of an
 * edge-to-edge page, as over a tablet's "Scollega tag" with 638 px of page left below it (CI run
 * 51877078393), and an iPad's home indicator over the page's (17.5 and 26.5: the same button, and
 * "Paga 20,00 €", rented Mac, 26 Dec 2026). How far it went; 0 where it already stood clear or nothing around it could scroll.
 */
export function liftFromBottom(edge: number): number {
	const control = marked();
	if (!control) return 0;
	const view = window.visualViewport;
	const bottom = (view ? view.offsetTop + view.height : innerHeight) - edge;
	const start = control.getBoundingClientRect().bottom;
	for (let e = control.parentElement; e && control.getBoundingClientRect().bottom - bottom > 0.5; e = e.parentElement) {
		if (e !== document.scrollingElement && !/(auto|scroll)/.test(styleOf(e).overflowY)) continue;
		const before = e.scrollTop;
		const foot = control.getBoundingClientRect().bottom;
		e.scrollTo({ top: before + (foot - bottom), behavior: 'instant' });
		// A box whose scroll does not carry the control (one fixed, or in the top layer) is put back.
		if (Math.abs(control.getBoundingClientRect().bottom - foot) < 0.5) e.scrollTo({ top: before, behavior: 'instant' });
	}
	return Math.max(0, start - control.getBoundingClientRect().bottom);
}

/**
 * Where a finger can take hold of a zoomed page to move it, in CSS px of the part that shows: a place whose
 * touches the app leaves to the browser. Null where there is none in sight, and in any page but Firefox's
 * desktop site, which Firefox zooms by itself: a page the app laid out wider than the screen shows is a fault,
 * and a press there must fail as it always did.
 */
export function panFrom(): { x: number; y: number } | null {
	if (!desktopSite(document.documentElement.clientWidth)) return null;
	const { offsetLeft, offsetTop, width, height } = viewport().visual;
	for (const down of [0.5, 0.25, 0.75, 0.1, 0.9])
		for (const across of [0.5, 0.25, 0.75, 0.1, 0.9]) {
			let e = document.elementFromPoint(offsetLeft + width * across, offsetTop + height * down);
			if (!e) continue;
			while (e && /^(auto|manipulation|)$/.test(styleOf(e).touchAction)) e = e.parentElement;
			if (!e) return { x: width * across, y: height * down };
		}
	return null;
}

/** How many marks the page's documents still hold: none once `erase` ran. */
export function marksLeft(): number {
	let left = 0;
	for (const doc of documents()) left += doc.querySelectorAll('[' + MARKER + ']').length;
	return left;
}

/**
 * Lays a box of the suite's own over the whole layer the marked control is in (the open dialog, or the
 * window) for two frames, then takes it away, so that a browser that left the erased marks on the screen
 * paints that place anew (Firefox on Android 12 kept the top mark of the Esse3 dialog's button for 6 to
 * 10 s: CI runs 51976516744, 52122564327, 52150353281). Over the whole layer, not the control's box: in
 * device run 52401706416 a box over the button left the mark's strip as it was, and the stale part of the
 * screen need not lie where the page says the control is (Firefox's toolbar and keyboard move what it
 * draws). No element of the app's is touched: the box goes into the open dialog, or the body, fixed over
 * all of it (over the dialog's own box where a transform makes fixed relative to it). Its colour is next to
 * nothing, and it is no mark (`marksLeft`).
 */
export async function repaintOver(): Promise<void> {
	const control = marked();
	if (!control) return;
	const box = control.ownerDocument.createElement('span');
	box.setAttribute('aria-hidden', 'true');
	box.style.cssText = 'position:fixed;inset:0;margin:0;padding:0;border:0;z-index:2147483647;pointer-events:none;background:rgba(127,127,127,0.004)';
	(control.closest('dialog[open]') ?? control.ownerDocument.body).appendChild(box);
	await frames(2);
	box.remove();
	await frames(2);
}

/** The box `fillWindow` lays over the page. */
let fill: HTMLElement | undefined;

/**
 * Lays one colour over the whole window, two frames later drawn, or with null takes it away again: for a
 * device to see that the screen still shows what the page draws (devices/android/windowDraws.ts). On the
 * suite's blank page only: an open dialog would lie over it.
 */
export async function fillWindow(colour: string | null): Promise<void> {
	fill?.remove();
	fill = undefined;
	if (colour === null) return;
	fill = document.createElement('span');
	fill.setAttribute('aria-hidden', 'true');
	fill.style.cssText = 'position:fixed;inset:0;margin:0;padding:0;border:0;z-index:2147483647;pointer-events:none;background:' + colour;
	document.body.appendChild(fill);
	await frames(2);
}

/** Removes every mark and gives back the style attribute `paint` changed. Safe to call twice. */
export function erase(): void {
	for (const doc of documents()) eraseIn(doc);
}

function eraseIn(doc: Document): void {
	for (const mark of doc.querySelectorAll('[' + MARKER + ']')) mark.remove();
	for (const holder of doc.querySelectorAll<HTMLElement>('[' + KEPT + ']')) {
		const style = holder.getAttribute(KEPT);
		if (style) holder.setAttribute('style', style);
		else holder.removeAttribute('style');
		holder.removeAttribute(KEPT);
	}
}
