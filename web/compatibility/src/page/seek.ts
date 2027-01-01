// Finding the control a step is about, as a person would, and marking it for native taps.
import { type Sought, TARGET, type Within } from './contract.ts';
import { type Control, describe, documents, frames, pressedFor, reveal, scrollWindow, styleOf, viewport } from './dom.ts';
import { desktopSite } from './width.ts';
import { FIREFOX } from './firefoxPlace.ts';
import { COLUMN, DOWN, marked, transitioning } from './marks.ts';
import { BAND, middleReached, reachableColumn } from './place.ts';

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
