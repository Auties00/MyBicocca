// The layout audit. Scrolls to every control a student can use and checks that a finger would reach
// it there, that the page does not overflow sideways, that no word is split over lines, that no text
// is cut off without an ellipsis, that the tab bar's names stand whole, all four or none, that no
// button is off the side of its sheet, that an open menu lies on top, that the end of the page is not
// under the tab bar, that what is fixed stays in the window, that what is sticky follows a box that
// scrolls, that nothing fixed lies over the heading of another fixed part or cuts the lines by it, and
// that a small calendar day answers a tap anywhere in its square.
import {
	belongs,
	collect,
	CONTROLS,
	couldNotRead,
	describe,
	drawn,
	frames,
	notRead,
	overflow,
	ownText,
	pause,
	pressedFor,
	popped,
	POPOVERS,
	reveal,
	scrollWindow,
	shown,
	splits,
	still,
	styleOf,
	topLayer,
	visibleOffset,
	type Control
} from './dom.ts';
import { lostColours } from './colours.ts';
import { asksDesktop } from './features.ts';
import { ADRIFT, BARE_TOO, DESKTOP_SITE_ZOOMED, NARROW_STRIP } from './options.ts';
import { brokenTitle, brokenWords } from './words.ts';

/**
 * The part of the page a person sees. Zoomed in, the rest is a pan away: the page's own window counts. So it
 * does where the visible part is wider than the window: Firefox 115 on an Android tablet turned upright goes on
 * saying 1109x631 of a window of 693x1047 (31-tablet-firefox-1 and -2, CI run 52878852159), while the screen
 * shows the whole window.
 */
function view() {
	const vv = window.visualViewport;
	const offset = visibleOffset(vv, { x: scrollX, y: scrollY });
	return vv && vv.width > innerWidth - 2 && vv.width < innerWidth + 40
		? { left: offset.left, top: offset.top, width: vv.width, height: vv.height }
		: { left: 0, top: 0, width: innerWidth, height: innerHeight };
}

/** The page wider than its window, as the audit says it. */
function sideways(): string | undefined {
	const wide = overflow();
	if (!wide) return undefined;
	return (
		'Horizontal page overflow ' +
		wide.scrollWidth +
		' > ' +
		wide.clientWidth +
		(wide.wide ? ' at ' + describe(wide.wide) : '')
	);
}

/**
 * The page laid out wider than the screen shows it, at the scale the page asked for: its right part is
 * then a pan away, closers and footer buttons included. A page zoomed by the person or by the browser
 * (Firefox zooms to a field) shows part of itself by nature, so only a scale within 0.02 of the
 * viewport's own initial-scale counts (31-phone-firefox-1 and 29-phone-chrome-1 in CI: "width=569,
 * initial-scale=0.975" with 450 pixels shown, and every press there found no marker).
 *
 * Not so the desktop site of Firefox for Android, which it asks for on its own on a large screen (a tablet, an
 * unfolded foldable) and on a phone where the person does: it lays the page out DESKTOP_WIDTH wide whatever the viewport asks, fits it to the screen,
 * and zooms to a field the person types in, to scale 1 there, which the viewport asks for too (846 of 980
 * shown, android-35-foldable-firefox-3, CI run 51976516744). There an open dialog and its buttons are
 * judged against what the screen shows instead, and the zoom is said as a note (DESKTOP_SITE_ZOOMED).
 */
function widerThanShown(): string[] {
	const vv = window.visualViewport;
	if (!vv) return [];
	const content = document.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? '';
	const asked = Number(/initial-scale=([\d.]+)/.exec(content)?.[1] ?? 1);
	if (Math.abs(vv.scale - asked) > 0.02) return [];
	// What the screen shows, in the page's pixels at the scale the page asked for: within the 0.02 above,
	// the scale may still differ a little from it (the app accepts that after a field is left).
	const laid = document.documentElement.clientWidth;
	const shown = (vv.width * vv.scale) / asked;
	// All of it on the screen now is no pan away either: a tablet's desktop site at text 300 %, 980 / 3 px wide, is
	// fitted by Firefox at 0.612, a little under the 0.625 the app asks for (android-30-tablet-firefox-1, CI run 53017330283).
	if (laid - Math.max(shown, vv.width) <= 2) return [];
	const numbers = `${laid} px at scale ${vv.scale.toFixed(3)}, ${Math.round(shown)} shown at the scale asked (${asked})`;
	if (desktopSite(laid))
		return [`${DESKTOP_SITE_ZOOMED}${Math.round(laid - shown)} px a pan away, ${numbers}`, ...outsideShown(vv)];
	return [`The page is laid out ${Math.round(laid - shown)} px wider than the screen shows: ${numbers}`];
}

/** The width Firefox lays the desktop site out at, whatever the viewport asks, before its zoom for the system's text size. */
const DESKTOP_WIDTH = 980;

/**
 * Whether this is the desktop site of Firefox for Android: Firefox, a touch screen, a user agent that
 * names neither Android nor a phone, and the page laid out as wide as Firefox lays that site out.
 */
export function desktopSite(laid: number): boolean {
	return /Firefox\//.test(navigator.userAgent) && asksDesktop() && navigator.maxTouchPoints > 0 && desktopWidth(laid);
}

/**
 * Whether `laid` is DESKTOP_WIDTH divided by a zoom Firefox can have (its Document::GetViewportInfo): it zooms
 * by the system's text size, and a screen pixel is a whole number of sixtieths of a CSS px with the zoom and
 * without. So a phone's page is 1143 px wide with the text at 85 % (980 x 35/30, a pixel ratio of 60/35), 871
 * at 115 % (980 x 16/18), an unfolded foldable's 1150 at 85 % (980 x 27/23; CI run 52878852159). The zoom
 * is taken from 0.8 to 3: Android's text sizes go from 85 to 200 %, and the suite sets up to 300 %;
 * `zoomed` is rounded, so 3 times it may miss that by half a sixtieth (440 dpi: 22 against 7).
 */
function desktopWidth(laid: number): boolean {
	const zoomed = Math.round(60 / devicePixelRatio);
	const plain = Math.round((DESKTOP_WIDTH * zoomed) / laid);
	return plain >= 0.8 * zoomed && plain <= 3 * (zoomed + 0.5) && Math.abs((DESKTOP_WIDTH * zoomed) / plain - laid) <= 1;
}

/**
 * The open dialogs and popovers (a menu, a select's list) not wholly inside what the screen shows (`vv`,
 * in the window's pixels), and their buttons not wholly inside it across: how far a dialog body scrolls
 * is judged by its own check.
 */
function outsideShown(vv: VisualViewport): string[] {
	const left = vv.offsetLeft;
	const top = vv.offsetTop;
	const right = left + vv.width;
	const bottom = top + vv.height;
	const span = (r: DOMRect) => `${Math.round(r.left)} to ${Math.round(r.right)} across, ${Math.round(r.top)} to ${Math.round(r.bottom)} down`;
	const seen = `of ${Math.round(left)} to ${Math.round(right)} across, ${Math.round(top)} to ${Math.round(bottom)} down shown`;
	const out: string[] = [];
	const open = [...document.querySelectorAll('dialog[open]'), ...[...document.querySelectorAll(POPOVERS)].filter(popped)];
	for (const dialog of open) {
		if (!shown(dialog)) continue;
		const r = dialog.getBoundingClientRect();
		if (r.left < left - 2 || r.right > right + 2 || r.top < top - 2 || r.bottom > bottom + 2)
			out.push(`A ${dialog.matches('dialog') ? 'dialog' : 'popover'} off what the screen shows: ${describe(dialog)} (${span(r)} ${seen})`);
		for (const e of dialog.querySelectorAll(CONTROLS)) {
			if (!shown(e)) continue;
			const c = e.getBoundingClientRect();
			if (c.width > 0 && (c.left < left - 2 || c.right > right + 2))
				out.push(`A button off what the screen shows: ${describe(e)} (${span(c)} ${seen})`);
		}
	}
	return out;
}

/**
 * The smallest visible part of a control that still counts as reachable: about a line of small text,
 * which a finger aims at on purpose (a stacked card's title row). A sliver a few pixels wide is not
 * pressed on purpose, so a control showing only that stays covered.
 */
export const MIN_PART = 16;

/**
 * What covers `target` where `hit` was found and scrolls with it: the hit's highest ancestor that does
 * not hold the target. Nothing for a bar that stays put (fixed or sticky): scrolling moves the target
 * from under it, and the strips below are pressed only once scrolled into view. What sticks inside a
 * card (its title, while the card passes) goes with that card, which is then what covers.
 */
function coverer(hit: Element, target: Element): Element | undefined {
	let e = hit;
	for (;;) {
		const { position } = styleOf(e);
		if (position === 'fixed') return undefined;
		if (!e.parentElement || e.parentElement.contains(target)) return position === 'sticky' ? undefined : e;
		e = e.parentElement;
	}
}

/** The corners and the middle of the square to press around a point, in the window. */
const squareAt = (x: number, y: number, halfWidth: number, halfHeight = halfWidth) => [
	[x, y],
	[x - halfWidth, y - halfHeight],
	[x + halfWidth, y - halfHeight],
	[x - halfWidth, y + halfHeight],
	[x + halfWidth, y + halfHeight]
];

/**
 * The square's points brought inside the control's round corners: past them it does not answer though
 * nothing lies over it. A card of the calendar's week at 300 %, 12 px by 24 and wider than its day, had the
 * next day under its corners, and counted as covered wherever it was scrolled.
 */
function insideCorners(target: Element, points: number[][]): number[][] {
	const r = target.getBoundingClientRect();
	const style = styleOf(target);
	const radii = (value: string) => {
		const [x, y = x] = value.split(' ');
		const px = (size: string, whole: number) => (parseFloat(size) || 0) * (size.endsWith('%') ? whole / 100 : 1);
		const [across, up] = [px(x, r.width), px(y, r.height)];
		// Too large for a side they shrink together, as browsers draw them: a pill's ends are half circles.
		const fits = Math.min(1, r.width / (2 * across || 1), r.height / (2 * up || 1));
		return [across * fits, up * fits];
	};
	return points.map(([x, y]) => {
		const onLeft = x < (r.left + r.right) / 2,
			onTop = y < (r.top + r.bottom) / 2;
		const corner = onTop
			? onLeft ? style.borderTopLeftRadius : style.borderTopRightRadius
			: onLeft ? style.borderBottomLeftRadius : style.borderBottomRightRadius;
		const [rx, ry] = radii(corner);
		if (rx < 1 || ry < 1) return [x, y];
		// From the middle of the corner's curve, in radii: beyond 1 is outside it.
		const middleX = onLeft ? r.left + rx : r.right - rx,
			middleY = onTop ? r.top + ry : r.bottom - ry;
		const across = Math.max(0, onLeft ? middleX - x : x - middleX) / rx,
			up = Math.max(0, onTop ? middleY - y : y - middleY) / ry;
		const far = Math.hypot(across, up),
			most = Math.max(0, 1 - 1 / Math.min(rx, ry));
		if (!across || !up || far <= most) return [x, y];
		const [dx, dy] = [(across / far) * most * rx, (up / far) * most * ry];
		return [onLeft ? middleX - dx : middleX + dx, onTop ? middleY - dy : middleY + dy];
	});
}

/** Whether the control that `scrolledClear` freed last is still free there. A bar may follow the scroll late. */
let stillClear: (() => boolean) | undefined;

/** How far the page or a box is scrolled from one place tried to the next, in `scrolledClear`. */
const SCROLL_STEP = 8;

/** The boxes `e` stands in that a finger can scroll up and down, the innermost first. */
function scrollableAround(e: Element): Element[] {
	const boxes: Element[] = [];
	for (let a = e.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement)
		if (a.scrollHeight > a.clientHeight + 1 && /^(auto|scroll)$/.test(styleOf(a).overflowY)) boxes.push(a);
	return boxes;
}

/** Scrolls a box at once by so much; what of it the box could not go. */
function scrollBox(box: Element, by: number): number {
	const before = box.scrollTop;
	try {
		box.scrollTo({ top: before + by, behavior: 'instant' });
	} catch {
		box.scrollTop = before + by;
	}
	return by - (box.scrollTop - before);
}

/**
 * Whether scrolling the page, or the boxes in it that scroll, brings every point of the square from under
 * what stays put over it. The page first; then the boxes around the control, the page only for what they
 * cannot go: the hours of the calendar's day scroll in a page that does not, and the day's last card was
 * taken for lost under the button (433 and 444 px high, Firefox on Android 11 and 15, CI run 52878852159). All is
 * looked at in the middle of the window first, and in a low one that is where the floating button
 * stands: of a small phone on its side 208 px show, the button from 66 to 118 (Android 13, CI run
 * 51780356296). Tried only under something fixed or sticky; what stays covered at every place is covered.
 * `under` takes what covers it once nothing that stays put does: the button may hide a card stacked over it.
 */
function scrolledClear(target: Element, square: number[][], under: (Element | null)[] = []): boolean {
	const boxes = scrollableAround(target);
	const stays = (hit: Element | null) => {
		for (let a = hit; a; a = a.parentElement) if (/fixed|sticky/.test(styleOf(a).position)) return !a.contains(target);
		// Outside the box the control scrolls in, it stays put as that box scrolls: the calendar's header over the
		// week, once a card's middle was scrolled as far up as it (Android 9, a page of 196 px, run 53050759109).
		return !!hit && !!boxes[0] && !boxes[0].contains(hit);
	};
	if (!square.some(([x, y]) => stays(document.elementFromPoint(x, y)))) return false;
	const home = scrollY;
	const at = target.getBoundingClientRect();
	const points = square.map(([x, y]) => [x - at.left, y - at.top]);
	const above = Math.min(...points.map(([, y]) => y)),
		below = Math.max(...points.map(([, y]) => y));
	const v = view();
	const tops: number[] = [];
	for (let top = v.top + 1; top + below - above < v.top + v.height; top += SCROLL_STEP) tops.push(top);
	const homes = boxes.map((box) => box.scrollTop);
	const byBoxes = (top: number) => {
		let by = target.getBoundingClientRect().top + above - top;
		for (const box of boxes) if (Math.abs(by) >= 1) by = scrollBox(box, by);
		if (Math.abs(by) >= 1) scrollWindow({ top: scrollY + by });
	};
	const places = tops.map((top) => () => scrollWindow({ top: home + at.top + above - top }));
	if (boxes.length) places.push(() => scrollWindow({ top: home }), ...tops.map((top) => () => byBoxes(top)));
	for (const go of places) {
		go();
		// Read again: at the page's ends it goes less far, and a control may stick.
		const hits = () => {
			const now = target.getBoundingClientRect();
			return points.map(([x, y]) => {
				const from = now.top + y;
				return from >= v.top && from < v.top + v.height ? document.elementFromPoint(now.left + x, from) : null;
			});
		};
		const free = () => hits().every((hit) => belongs(hit, target));
		if (free()) {
			stillClear = free;
			return true;
		}
		if (!under.length && hits().every((hit) => hit && !stays(hit))) under.push(...hits());
	}
	boxes.forEach((box, i) => scrollBox(box, homes[i]! - box.scrollTop));
	scrollWindow({ top: home });
	return false;
}

/**
 * Whether a part of the control that nothing found over it covers, at least MIN_PART on each side, can
 * be reached: the bands along its edges left free by those elements (the top of a card stepped under a
 * later one, its left edge) are each scrolled to the middle of the view and pressed there. A control
 * narrower than MIN_PART (a card of the calendar's week at 300 %, 7 px) must have its whole width free,
 * MIN_PART high; the audit names it (NARROW_STRIP).
 */
function reachableStrip(target: Element, r: DOMRect, blockers: (Element | null)[]): boolean {
	const covering = (hits: (Element | null)[]) =>
		hits.filter((b): b is Element => !!b && !belongs(b, target)).map((b) => coverer(b, target)).filter((b): b is Element => !!b);
	const found = new Set(covering(blockers));
	const at = target.getBoundingClientRect();
	const wide = Math.min(MIN_PART, r.width);
	const covers = [...found]
		.map((b) => b.getBoundingClientRect())
		.filter((c) => c.right > r.left && c.left < r.right && c.bottom > r.top && c.top < r.bottom);
	if (!covers.length) return false;
	const top = Math.min(...covers.map((c) => c.top)),
		bottom = Math.max(...covers.map((c) => c.bottom)),
		left = Math.min(...covers.map((c) => c.left)),
		right = Math.max(...covers.map((c) => c.right));
	const bands = [
		{ x: 0, y: 0, w: r.width, h: top - r.top },
		{ x: 0, y: bottom - r.top, w: r.width, h: r.bottom - bottom },
		{ x: 0, y: 0, w: left - r.left, h: r.height },
		{ x: right - r.left, y: 0, w: r.right - right, h: r.height }
	].filter((b) => b.w >= wide && b.h >= MIN_PART);
	const holder = target as HTMLElement;
	const more = new Set<Element>();
	for (const band of bands) {
		// A box over the band, inside the control, so the browser scrolls it into view as it would the
		// control: through every scrolling ancestor, clear of nothing but the view's edges.
		const positioned = styleOf(holder).position !== 'static';
		const before = holder.style.position;
		if (!positioned) holder.style.position = 'relative';
		const probe = document.createElement('span');
		probe.style.cssText =
			`position:absolute;left:${band.x - holder.clientLeft}px;top:${band.y - holder.clientTop}px;` +
			`width:${band.w}px;height:${band.h}px;pointer-events:none;visibility:hidden;margin:0;padding:0`;
		holder.appendChild(probe);
		let square: number[][];
		try {
			reveal(probe, 'center', 'center');
			// A MIN_PART square (no wider than the control) at the band's middle, in the view, every corner of
			// it on the control.
			const p = probe.getBoundingClientRect();
			const v = view();
			const half = MIN_PART / 2 - 1,
				across = wide / 2 - 1;
			const x = Math.min(Math.max((p.left + p.right) / 2, v.left + across), v.left + v.width - across - 1),
				y = Math.min(Math.max((p.top + p.bottom) / 2, v.top + half), v.top + v.height - half - 1);
			square = squareAt(x, y, across, half);
		} finally {
			probe.remove();
			if (!positioned) holder.style.position = before;
		}
		// Hit only once the control is static again: positioned, it would paint over what covers it.
		if (square.every(([a, b]) => belongs(document.elementFromPoint(a, b), target))) return true;
		if (scrolledClear(target, square)) return true;
		for (const e of covering(square.map(([a, b]) => document.elementFromPoint(a, b)))) if (!found.has(e)) more.add(e);
	}
	// The next card of a pile, which had stood under the day heads as the spots were looked at (the calendar's
	// week, Firefox on Android, 26 Dec 2026): what it leaves free is less, and tried again.
	if (!more.size) return false;
	const now = target.getBoundingClientRect();
	return reachableStrip(target, new DOMRect(r.left + now.left - at.left, r.top + now.top - at.top, r.width, r.height), [...found, ...more]);
}

/**
 * Whether it stays put while its box scrolls (a calendar's day heads). Browsers centre such a control in
 * its box first, though it cannot move there, and the page scrolls on as if it had: each try takes half a
 * box off the box's scroll and leaves the control as far out as before. Asked only to bring it into view
 * ('nearest'), they leave the box alone and scroll the page to it, as a person would.
 */
function sticks(e: Element) {
	for (let a: Element | null = e; a; a = a.parentElement) if (styleOf(a).position === 'sticky') return true;
	return false;
}

/** The box `e` scrolls in or, `position: sticky`, sticks to; none where that is the window. */
function scroller(e: Element): Element | null {
	let box = e.parentElement;
	while (box && box !== document.body && /^(visible|clip)$/.test(styleOf(box).overflowY)) box = box.parentElement;
	return box === document.body ? null : box;
}

/**
 * What is `position: sticky` in a box that hides what is too much and never scrolls (`overflow: hidden`):
 * it follows nothing, and stands as far from that box's edge as it should from the window's, whole and
 * uncut. In Safari 15 the calendar's cards were such boxes, by the styles' fallback for `clip`: an event's
 * name stood 125 px under its card's top.
 */
function held(e: Element): string | undefined {
	if (styleOf(e).position !== 'sticky' || !shown(e)) return undefined;
	const box = scroller(e);
	return box && styleOf(box).overflowX === 'hidden' && styleOf(box).overflowY === 'hidden'
		? 'Sticks to a box that does not scroll: ' + describe(e)
		: undefined;
}

/** Scrolls a control into view and says what keeps a finger from it, if anything. */
function look(
	e: Control,
	target: Element,
	explain = false,
	block: ScrollLogicalPosition = 'center'
): string | undefined {
	stillClear = undefined;
	reveal(target, block, 'center');
	const boxes = [...target.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
	if (!boxes.length) return undefined;
	const v = view();
	const r = boxes.sort((a, b) => b.width * b.height - a.width * a.height)[0];
	const left = Math.max(r.left, v.left),
		right = Math.min(r.right, v.left + v.width),
		top = Math.max(r.top, v.top),
		bottom = Math.min(r.bottom, v.top + v.height);
	// Where it ended up and what showed, in the message: on iOS 26.0 a page's back link, whose page was
	// scrolled to its top, could not say why (CI run 51320866412, ios-26.0-phone-2, 43 pages).
	if (right - left < Math.min(r.width, 24) - 1 || bottom - top < Math.min(r.height, 24) - 1)
		return (
			'Cannot be scrolled into view: ' +
			describe(e) +
			` (at ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}; shown ${Math.round(v.left)},${Math.round(v.top)} ${Math.round(v.width)}x${Math.round(v.height)}; scrolled to ${Math.round(scrollY)})`
		);
	const x = (left + right) / 2,
		y = (top + bottom) / 2;
	const hit = document.elementFromPoint(x, y);
	if (belongs(hit, target) || belongs(hit, e)) return undefined;
	// A larger control may hold smaller ones of its own: look for any spot that still works. One free spot
	// does not make a control narrower than MIN_PART reachable: it needs a free strip (below).
	const spots = [0.08, 0.25, 0.75, 0.92].flatMap((f) => [
		[left + (right - left) * f, y],
		[x, top + (bottom - top) * f]
	]);
	if (r.width >= MIN_PART && spots.some(([a, b]) => belongs(document.elementFromPoint(a, b), target)))
		return undefined;
	// Overlapping cards may be stacked by design, each a step lower: an earlier one shows only a strip.
	const blockers = [hit, ...spots.map(([a, b]) => document.elementFromPoint(a, b))];
	// A 24 px target's square (WCAG 2.5.8), or the whole of a smaller one.
	const half = (from: number, to: number) => Math.min(11, (to - from) / 2 - 1);
	const under: (Element | null)[] = [];
	if (scrolledClear(target, insideCorners(target, squareAt(x, y, half(left, right), half(top, bottom))), under)) return undefined;
	if (reachableStrip(target, r, [...blockers, ...under]))
		return r.width < MIN_PART ? `${NARROW_STRIP}${describe(e)}, ${Math.round(r.width)} px wide` : undefined;
	// Where it was and how far the page could go, the first time: what cannot be scrolled clear.
	const where = !explain
		? ''
		: ` (at ${Math.round(y)} of ${Math.round(v.height)}, scrolled ${Math.round(scrollY)} of ${
				document.documentElement.scrollHeight - innerHeight
			}${hit ? ', its top at ' + Math.round(hit.getBoundingClientRect().top) : ''})`;
	return 'Covered: ' + describe(e) + ' by ' + (hit ? describe(hit) : 'nothing') + where;
}

/** Whether the element is clamped or ends in an ellipsis: what it cuts off, it cuts off on purpose. */
const clamped = (style: CSSStyleDeclaration) =>
	(!!style.webkitLineClamp && style.webkitLineClamp !== 'none') || style.textOverflow === 'ellipsis';

/** Text cut off by its box without an ellipsis. */
function cutOff(e: Element) {
	if (!ownText(e)) return false;
	const style = styleOf(e);
	if (!/hidden|clip/.test(style.overflow) || clamped(style)) return false;
	if (style.clipPath !== 'none' || !shown(e)) return false;
	const r = e.getBoundingClientRect();
	if (r.width < 4 || r.height < 4) return false;
	return (e.scrollWidth > e.clientWidth + 2 && !stands(e)) || e.scrollHeight > e.clientHeight + 4;
}

/**
 * Whether everything in the box stands between its sides: each line of its text and each element, where
 * it is drawn. Safari 17.5 (page zoom 300 %, 25 Dec 2026) told 99 px of scrollWidth of a 94 px paragraph
 * whose widest line, "supporto.", ends at 94 and is whole on the screen. What cannot be measured so
 * (text of the style sheet, a shadow root) leaves the browser its word.
 */
function stands(e: Element) {
	const box = e.getBoundingClientRect();
	const drawn = e instanceof HTMLElement && e.offsetWidth ? box.width / e.offsetWidth : 1;
	// Turned or bent, its sides are not the screen's. `offsetWidth` is whole pixels: off by more in a tall box.
	if (e instanceof HTMLElement && Math.abs(box.height - e.offsetHeight * drawn) > Math.max(2, box.height * 0.02)) return false;
	const left = box.left + e.clientLeft * drawn;
	const right = left + e.clientWidth * drawn;
	const within = (rects: Iterable<DOMRect>) => [...rects].every((r) => r.width === 0 || (r.left >= left - 2 * drawn && r.right <= right + 2 * drawn));
	const styled = (x: Element) => ['::before', '::after'].some((pseudo) => !/^(none|normal|""|'')$/.test(getComputedStyle(x, pseudo).content));
	const inside = [...e.querySelectorAll('*')];
	if ([e, ...inside].some((x) => x.shadowRoot || styled(x))) return false;
	if (!inside.every((child) => within(child.getClientRects()))) return false;
	const texts = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
	const range = document.createRange();
	for (let text = texts.nextNode(); text; text = texts.nextNode()) {
		range.selectNodeContents(text);
		if (!within(range.getClientRects())) return false;
	}
	return true;
}

/**
 * What is wrong with the names in the phone's tab bar. An ellipsis there is no design: "Calend…" and
 * "E-lear…" say less than an icon alone. They stand whole, all of them, or none is drawn; a tab
 * without its name on screen still has it for a screen reader; and no tab is pushed out of the bar.
 */
function* tabNames(): Generator<string> {
	const bar = [...document.querySelectorAll('[data-shell-tabbar]')].find(shown);
	if (!bar) return;
	const room = bar.getBoundingClientRect();
	const range = document.createRange();
	const drawn: Element[] = [];
	const missing: Element[] = [];
	for (const tab of bar.querySelectorAll('a[href]')) {
		const name = [tab, ...tab.querySelectorAll('*')].find((e) => ownText(e) && !e.closest('svg'));
		const read = !!name && shown(name);
		const box = tab.getBoundingClientRect();
		if (box.left < room.left - 1 || box.right > room.right + 1)
			yield 'A tab out of its bar: ' + describe(tab);
		if (!read && !tab.getAttribute('aria-label'))
			yield 'A tab without a name: ' + describe(tab);
		let seen = read;
		for (let e: Element | null = name ?? null; e && e !== bar; e = e.parentElement)
			if (Number(styleOf(e).opacity) === 0) seen = false;
		if (!name || !seen) {
			missing.push(tab);
			continue;
		}
		drawn.push(tab);
		// A translator puts the words in an element of its own, in the line: it is as wide as they are, and
		// Firefox tells its scrollWidth beside a clientWidth of 0. The box round it cuts them.
		let holder = name;
		while (holder !== tab && styleOf(holder).display === 'inline') holder = holder.parentElement!;
		// In fractions of a pixel: half a pixel too wide already ends in an ellipsis.
		range.selectNodeContents(name);
		const over = range.getBoundingClientRect().width - holder.getBoundingClientRect().width;
		if (over > 0.1 || holder.scrollWidth > holder.clientWidth + 1)
			yield 'A tab\u2019s name cut short: ' + describe(tab);
	}
	if (drawn.length && missing.length)
		yield 'Tabs with a name beside tabs without: ' + missing.map(describe).join(', ');
}

/**
 * The controls a sheet or dialog leaves off its side. It scrolls down, and nothing says that it moves
 * sideways too: `look` brings such a button into view, a person does not know it is there (the menus of
 * the calendars' list, page zoom 300 % on iOS 26.5). What stands in a row made to be swept aside, or is
 * cut by a box of its own inside, is that box's.
 */
function* offSheet(sheet: Element): Generator<string> {
	for (const box of [sheet, ...sheet.querySelectorAll('.content, .body')]) {
		const sideways = (e: Element) => styleOf(e).overflowX !== 'visible';
		if (!sideways(box) || !shown(box) || box.scrollWidth <= box.clientWidth + 1) continue;
		const at = box.scrollLeft;
		box.scrollLeft = 0;
		const left = box.getBoundingClientRect().left + box.clientLeft;
		for (const e of box.querySelectorAll<Control>(CONTROLS)) {
			const target = pressedFor(e);
			if (e.type === 'hidden' || !shown(target)) continue;
			let within = target.parentElement;
			while (within && within !== box && !sideways(within)) within = within.parentElement;
			const r = target.getBoundingClientRect();
			if (within === box && (r.right > left + box.clientWidth + 2 || r.left < left - 2))
				yield `A button off the side of its sheet: ${describe(e)} (${Math.round(r.left - left)} to ${Math.round(r.right - left)} of ${box.clientWidth})`;
		}
		box.scrollLeft = at;
	}
}

/** Where the part of an element that its boxes let show ends: a list that scrolls in a box ends with it. */
function shownEnd(e: Element, main: Element) {
	let end = e.getBoundingClientRect().bottom;
	for (let p = e.parentElement; p && p !== main; p = p.parentElement)
		if (styleOf(p).overflowY !== 'visible') end = Math.min(end, p.getBoundingClientRect().bottom);
	return end;
}

/** What is left of a rectangle once the boxes that hide their overflow, up to `part`, have cut it. */
function uncut(r: DOMRect, e: Element, part: Element) {
	let { left, right, top, bottom } = r;
	for (let a: Element | null = e; a; a = a === part ? null : a.parentElement) {
		const { overflowX, overflowY } = styleOf(a);
		const box = a.getBoundingClientRect();
		if (overflowX !== 'visible') [left, right] = [Math.max(left, box.left), Math.min(right, box.right)];
		if (overflowY !== 'visible') [top, bottom] = [Math.max(top, box.top), Math.min(bottom, box.bottom)];
	}
	return { left, top, bottom, width: right - left, height: bottom - top };
}

/** Runs `read` with every box that scrolls round the element at its end, then puts each back. */
function atEnds<T>(e: Element, read: () => T): T {
	const boxes: [Element, number][] = [];
	for (let a = e.parentElement; a && a !== document.body; a = a.parentElement)
		if (/auto|scroll/.test(styleOf(a).overflowY)) boxes.push([a, a.scrollTop]);
	const put = (box: Element, top: number) => box.scrollTo({ top, behavior: 'instant' });
	for (const [box] of boxes) put(box, box.scrollHeight);
	try {
		return read();
	} finally {
		for (const [box, top] of boxes) put(box, top);
	}
}

/**
 * The fixed bar that hides the last line of a text, nearly from one end to the other (round ends leave a
 * letter free), at its middle or its lower part. A round button over a line's end is not meant, nor what
 * a person opened or what goes by itself (a dialog, a sheet, a toast).
 */
function barOver(e: Element): Element | undefined {
	const range = document.createRange();
	range.selectNodeContents(e);
	const line = [...range.getClientRects()].filter((r) => r.width >= 3 && r.height >= 5).pop();
	if (!line) return undefined;
	const steps = Math.max(10, Math.ceil(line.width / 8));
	for (const part of [0.5, 0.8]) {
		const over = new Map<Element, number>();
		for (let i = 0; i <= steps; i++) {
			const hit = document.elementFromPoint(line.left + 1 + ((line.width - 2) * i) / steps, line.top + line.height * part);
			const bar = hit && !hit.closest('dialog,[popover],[data-no-pull]') ? fixedPart(hit) : undefined;
			if (bar && !bar.contains(e)) over.set(bar, (over.get(bar) ?? 0) + 1);
		}
		for (const [bar, count] of over) if (count >= 0.85 * (steps + 1)) return bar;
	}
	return undefined;
}

/**
 * The text at the page's end: the last one, but in a box that scrolls and places its texts itself, the lowest of
 * them. The calendar's week ended with a deadline at 00:59, at the top of the hours: at their end it was
 * "cut off by its box" (iOS 15.5 and 17.5 with large text, CI run 52878852159).
 */
function lastOf(texts: Element[]): Element | undefined {
	const last = texts[texts.length - 1];
	let placed = false;
	for (let a: Element | null = last ?? null; a && a !== document.body; a = a.parentElement) {
		if (placed && a !== last && /auto|scroll/.test(styleOf(a).overflowY)) {
			const box = a;
			const bottom = (e: Element) => e.getBoundingClientRect().bottom;
			return texts.filter((e) => box.contains(e)).reduce((lowest, e) => (bottom(e) > bottom(lowest) ? e : lowest), last);
		}
		placed ||= styleOf(a).position === 'absolute';
	}
	return last;
}

/**
 * Whether the page's text can be scrolled to: the last one clear of the phone's tab bar, and the lowest
 * one above the end of the page and of the window. Safari 17 reckoned a grid's row taller than the page
 * it stood in, whose last rows then stayed under the window with nothing left to scroll.
 * No other fixed bar may lie over the page's last words either (the steps of a form). What such a bar
 * holds is judged by itself (`barUnderWindow`).
 */
function* endOutOfReach(): Generator<string> {
	const html = document.documentElement;
	scrollWindow({ top: html.scrollHeight });
	const bar = [...document.querySelectorAll('[data-shell-tabbar]')].find(shown);
	const main = document.querySelector('main');
	if (!main) return;
	const texts = textsOf(main).filter((e) => !inBar(e, main));
	const last = lastOf(endedBy(texts, main));
	// The map's list has a box of its own in a low window: a finger scrolls that to its end too. A box
	// squeezed to less than a line would hide the text, whose edge is above the bar then. A tight line
	// cuts a little of its letters' box as well, and a text for screen readers is 1 px wide.
	const hidden = () => {
		const r = last!.getBoundingClientRect();
		if (r.bottom > bar!.getBoundingClientRect().top + 1) return 'stays under the tab bar';
		const left = uncut(r, last!.parentElement!, main);
		return left.width > 1 && left.height < 0.6 * Math.min(r.height, 16) ? 'is cut off by its box' : '';
	};
	const why = bar && last && html.scrollHeight > innerHeight + 1 ? atEnds(last, hidden) : '';
	if (why) yield `The end of the page ${why}: ${describe(last!)}`;
	const over = last && !why ? atEnds(last, () => barOver(last)) : undefined;
	if (over) yield `The end of the page stays under a fixed bar: ${describe(last!)} under ${describe(over)}`;
	yield* endsBefore(texts, main, Math.min(innerHeight, main.getBoundingClientRect().bottom));
}

/**
 * Those the page's end is looked for in. Over the map it is the end of the sheet's list, whatever comes after the
 * sheet: where no map can be drawn a note does, and Chrome's audit took that for the end. But not of a sheet that
 * is not raised and cuts its last text off: raising it leads to that one, and the row it happens to cut at is no
 * end either. The map's list was "under the tab bar" on a tablet on its side, where the bars let go and the page
 * scrolls with the sheet lowered (CI run 53015081134). `turning` and `pages` raise it and look again.
 */
function endedBy(texts: Element[], main: Element): Element[] {
	const handle = [...main.querySelectorAll('.sheet button.handle[aria-expanded]')].find(shown);
	// In the lowest windows it has one place only, and no handle.
	const sheet = handle?.closest('.sheet') ?? main.querySelector('.sheet.still');
	const held = texts.filter((e) => sheet?.contains(e));
	const end = lastOf(held);
	if (!end) return texts;
	if (handle?.getAttribute('aria-expanded') !== 'false') return held;
	const r = end.getBoundingClientRect();
	return uncut(r, end.parentElement!, main).height > r.height - 1 ? held : texts.filter((e) => !held.includes(e));
}

/** The texts of the page's end, those of its bars among them. */
const textsOf = (main: Element) =>
	[...main.querySelectorAll('*')].filter(
		(e) =>
			shown(e) &&
			!/fixed|sticky/.test(styleOf(e).position) &&
			// What a fixed sheet holds (the agenda over the month) is the sheet's, not the page's end.
			!e.closest('[data-no-pull]') &&
			ownText(e) &&
			!e.closest('dialog,[popover],.maplibregl-map')
	);

/** Whether a text stands in a fixed bar of the page. */
const inBar = (e: Element, main: Element) => !!fixedPart(e) && !fixedPart(e)!.contains(main);

/** The text that goes furthest past `end`. */
function* endsBefore(texts: Element[], main: Element, end: number): Generator<string> {
	let lowest: Element | undefined;
	let most = 1;
	for (const e of texts) {
		const past = shownEnd(e, main) - end;
		if (past > most) [lowest, most] = [e, past];
	}
	if (lowest) yield `The page ends ${Math.round(most)}px before its content: ${describe(lowest)}`;
}

/**
 * What a fixed bar of the page holds has only the window to stay in: Firefox on Android scrolls as far as with
 * its own bars shown, so without them the page ends above the window's foot, and the bar stands under its end.
 *
 * Firefox's desktop site on a tablet lets a script scroll further than a finger comes, with its toolbar folded
 * away: the part on the screen then starts above the window (-104 px, a finger stops at 0), and what is fixed
 * is drawn that much too low, off the screen (Firefox 162 on Android 9, CI run 53011802451). The page is put
 * back to where a finger leaves it before the bar is judged; a part that starts above the window still there
 * counts as it is told.
 */
async function barUnderWindow(): Promise<string[]> {
	const main = document.querySelector('main');
	if (!main) return [];
	const above = window.visualViewport?.offsetTop ?? 0;
	if (above < -1) {
		scrollWindow({ top: Math.max(0, scrollY + above) });
		await frames(2);
		await pause(150);
	}
	// Firefox on Android may tell the window's height from before its bar went, while it draws the page and what is
	// fixed to the new one (605 of 643, CI run 51976516744): the part of the page on the screen says it.
	const foot = Math.max(innerHeight, visualViewport ? visualViewport.offsetTop + visualViewport.height : 0);
	return collect('the bars at the end of the page', () => endsBefore(textsOf(main).filter((e) => inBar(e, main)), main, foot));
}

/**
 * What is `position: fixed` without staying in the window: in Chrome 120, Firefox 115 and Safari 17.5
 * a size container holds what is fixed inside it, and the page is one, so its main button stood at the
 * page's end. The controls' own check never met that, as it scrolls to each control first. Asked in two ways:
 * a box fixed beside it must stand where one in the body does (it needs no page longer than the
 * window), and with the page scrolled to the middle it must not have moved along. `bareBox` is for Safari on
 * iOS 26.0 alone (suite/safariShift.ts): a bare box beside the body is compared with and scrolled along, and
 * where it moved too the line says so (BARE_TOO).
 */
function* adrift(bareBox: boolean): Generator<string> {
	const fixed = [...document.body.querySelectorAll('*')].filter((e) => {
		const style = styleOf(e);
		if (style.position !== 'fixed' || style.display === 'none' || style.visibility !== 'visible') return false;
		return !e.closest('dialog,[popover],.maplibregl-map') && e.getClientRects().length > 0;
	});
	if (!fixed.length) return;
	const boxIn = (parent: Element) => {
		const box = document.createElement('i');
		box.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;margin:0;visibility:hidden';
		parent.append(box);
		return box;
	};
	const corner = (parent: Element) => {
		const box = boxIn(parent);
		const { left, top } = box.getBoundingClientRect();
		box.remove();
		return { left, top };
	};
	const html = document.documentElement;
	const free = corner(bareBox ? html : document.body);
	const lost = (e: Element) => ADRIFT + describe(e);
	for (const e of fixed) {
		const at = corner(e.parentElement ?? document.body);
		if (Math.abs(at.left - free.left) > 1.5 || Math.abs(at.top - free.top) > 1.5) yield lost(e);
	}
	const bare = bareBox ? boxIn(html) : undefined;
	const parts = bare ? [bare, ...fixed] : fixed;
	const tops = () => parts.map((e) => e.getBoundingClientRect().top);
	scrollWindow({ top: 0 });
	const from = scrollY;
	const before = tops();
	scrollWindow({ top: (html.scrollHeight - innerHeight) / 2 });
	const by = scrollY - from;
	const now = tops();
	const along = parts.filter((_, i) => Math.abs(before[i]! - now[i]! - by) < 2);
	bare?.remove();
	if (by <= 50) return;
	for (const e of along) if (e !== bare) yield lost(e) + (bare && along.includes(bare) ? BARE_TOO : '');
}

/** The highest fixed ancestor of an element, or itself; nothing for what scrolls with the page. */
function fixedPart(e: Element): Element | undefined {
	let part: Element | undefined;
	for (let a: Element | null = e; a; a = a.parentElement) if (styleOf(a).position === 'fixed') part = a;
	return part;
}

/** Whether a box between the element and its fixed part scrolls, so that a person can move it. */
function moves(e: Element, part: Element): boolean {
	for (let a: Element | null = e; a; a = a === part ? null : a.parentElement)
		if (/auto|scroll/.test(styleOf(a).overflowY) && a.scrollHeight > a.clientHeight + 1) return true;
	return false;
}

/**
 * The text of a fixed part's heading, and of the lines right beside or under it, with another fixed part
 * over it: no scrolling moves one clear of the other. The heading must stand whole; such a line whole, or
 * out of sight altogether. On a low phone the month's button lay over the longest dates of the folded
 * agenda, and the tab bar over half of the line that counts the day's events. Text that stands in a child of
 * the heading or of a line is not looked at, and what lies over it in a popover (a toast) goes by itself.
 */
function* covered(): Generator<string> {
	const range = document.createRange();
	for (const heading of document.body.querySelectorAll('h1,h2,h3')) {
		if (!shown(heading) || !ownText(heading) || heading.closest('dialog,[popover],.maplibregl-map')) continue;
		const part = fixedPart(heading);
		if (!part || moves(heading, part)) continue;
		const block = heading.parentElement!;
		const lines = block === part ? [heading] : [...block.children, block.nextElementSibling];
		for (const e of lines) {
			if (!e || !part.contains(e) || !shown(e) || !ownText(e)) continue;
			range.selectNodeContents(e);
			let free = false;
			let over: Element | undefined;
			for (const rect of range.getClientRects()) {
				const r = uncut(rect, e, part);
				if (r.width < 3 || r.height < 5) continue;
				// Read a few pixels apart along the line, both ends included, at its top, middle and foot.
				const steps = Math.max(1, Math.ceil((r.width - 2) / 4));
				for (const y of [r.top + 2, (r.top + r.bottom) / 2, r.bottom - 2])
					for (let i = 0; i <= steps; i++) {
						const hit = document.elementFromPoint(r.left + 1 + ((r.width - 2) * i) / steps, y);
						if (!hit) continue;
						if (hit === e) free = true;
						else if (!part.contains(hit) && !hit.closest('[popover]')) over ??= fixedPart(hit);
					}
			}
			if (!over || (e !== heading && !free)) continue;
			const what = e === heading ? 'A heading' : 'Part of a line by a heading';
			yield `${what} that cannot be scrolled clear: ${describe(e)} under ${describe(over)}`;
		}
	}
}

/**
 * An open menu, or other popover (not a toast, not a tooltip), with something else on top at its middle. In browsers
 * without popovers of their own (Chrome before 114, Firefox before 125, Safari before 17) a menu opened in a
 * sheet lay under the sheet, and its button seemed to do nothing. One a dialog was opened from may stay
 * open beneath it.
 */
function menusUnder(): string[] {
	const dialog = [...document.querySelectorAll('dialog[open]')].pop();
	return [...document.querySelectorAll(POPOVERS)].flatMap((menu) => {
		if (!popped(menu)) return [];
		const opener = menu.id && document.querySelector(`[aria-controls="${CSS.escape(menu.id)}"]`);
		if (dialog && !(opener && dialog.contains(opener))) return [];
		const r = menu.getBoundingClientRect();
		const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
		if (hit && menu.contains(hit)) return [];
		return [`An open menu under something else: ${describe(menu)} under ${hit ? describe(hit) : 'nothing in the window'}`];
	});
}

/** What is covered now and still is once the bars that follow the scroll have caught up with the page. */
async function headingsCovered(): Promise<string[]> {
	const first = collect('the fixed headings', covered);
	if (!first.length) return [];
	await frames(2);
	await pause(150);
	const still = collect('the fixed headings', covered);
	return first.filter((problem) => still.includes(problem));
}

/** A grid's square up to this size is a finger's width: all of it must belong to its one control. */
const SMALL_CELL = 64;

/** Whether a box drawn before or after the control's content widens the place it can be pressed in. */
const widened = (e: Element) =>
	['::before', '::after'].some((pseudo) => {
		const { content, position } = styleOf(e, pseudo);
		return position === 'absolute' && !['', 'none', 'normal'].includes(content);
	});

/**
 * The squares of a grid whose control leaves a part of them without effect. In Safari 15.5 and 17.5 a day
 * of the month was as high as its number, a third of the square a student sees.
 */
function* deadSquares(root: Element): Generator<string> {
	for (const cell of root.querySelectorAll('[role="gridcell"]')) {
		const controls = cell.querySelectorAll<HTMLElement>(CONTROLS);
		const r = cell.getBoundingClientRect();
		if (controls.length !== 1 || !shown(cell) || r.width > SMALL_CELL || r.height > SMALL_CELL) continue;
		if (widened(controls[0]!)) continue;
		const c = controls[0]!.getBoundingClientRect();
		if (c.width < r.width * 0.8 || c.height < r.height * 0.8)
			yield `A day answers in a part of its square only: ${describe(controls[0]!)}, ${Math.round(c.width)}x${Math.round(c.height)} of ${Math.round(r.width)}x${Math.round(r.height)}`;
	}
}

/**
 * Every problem of the layout in the top layer, or in `scope`, or in the page when nothing is open.
 * Scrolls as it goes and scrolls back where it started. What it cannot read is a problem of its own,
 * beside all the others. `bareBox`: see `adrift`.
 */
export async function audit(scope?: string | null, bareBox = false): Promise<string[]> {
	const problems: string[] = [];
	const root = scope ? document.querySelector(scope) : (topLayer()?.element ?? document.body);
	if (!root) return ['Missing ' + scope];
	couldNotRead();
	problems.push(
		...collect('the width of the page', () => [sideways()]),
		...collect('the width of the screen', widerThanShown),
		...[...root.querySelectorAll('*')].flatMap((e) => collect(e, () => [held(e)])),
		...collect('the open menus', menusUnder)
	);
	const home = { left: scrollX, top: scrollY };
	try {
		let handle: Element | undefined;
		try {
			handle = [...root.querySelectorAll('button.handle[aria-expanded]')].find(shown);
		} catch (error) {
			notRead("the sheet's handle", error);
		}
		const sheet = handle?.closest('.sheet');
		const expanded = handle?.getAttribute('aria-expanded') === 'true';
		const later: [Control, Element][] = [];
		for (const e of root.querySelectorAll<Control>(CONTROLS)) {
			if (e.disabled || e.type === 'hidden') continue;
			try {
				const popover = e.closest('[popover]');
				if (popover && !popped(popover)) continue;
				// The map pans: its pins pass under the panels, which is how a map works.
				if (e.closest('.maplibregl-map, .pin-layer')) continue;
				// For the keyboard only: it waits above the page until it has the focus.
				if (e.matches('a.skip')) continue;
				// What a half-open sheet holds is reached by opening it, what it hides by closing it.
				if (sheet && e !== handle && sheet.contains(e) !== expanded) continue;
				// The fields a design draws itself are invisible: their label is what is pressed.
				const target = pressedFor(e);
				if (!shown(target)) continue;
				const found = look(e, target);
				if (found || stillClear) later.push([e, target]);
			} catch (error) {
				notRead(e, error);
			}
		}
		// A bar that follows the scroll learns of a jump a few frames late. What still covers a control
		// once the page has caught up covers it. Told by its frames, not by a clock: a page that has drawn none
		// has not heard of the jump either, and what is found then says so. Waited for once: with many controls
		// a page that draws nothing would use up the scenario's time.
		let dead = false;
		for (const [e, target] of later) {
			try {
				const block = sticks(target) ? 'nearest' : 'center';
				look(e, target, false, block);
				const drew = await drawn(dead ? 1000 : undefined);
				dead ||= !drew;
				await pause(150);
				const found = look(e, target, !problems.some((p) => p.startsWith('Covered')), block);
				if (found) problems.push(drew ? found : found + ' (the page drew no frame meanwhile)');
				if (stillClear) {
					await frames(2);
					await pause(150);
					if (!stillClear()) problems.push('Covered again once the page has caught up: ' + describe(e));
				}
			} catch (error) {
				notRead(e, error);
			}
		}
		const range = document.createRange();
		const split = (e: Element) => shown(e) && !e.closest('svg, .maplibregl-map') && splits(e, range);
		for (const e of root.querySelectorAll('*'))
			problems.push(...collect(e, () => [split(e) ? 'A word split over lines: ' + describe(e) : undefined]));
		// What moves is looked at again at rest: the scrolling above folds the page's round button to its icon and opens it
		// again, and its words were read half open (android-34-tablet-firefox-1, CI run 53129632384).
		const cut = [...root.querySelectorAll('*')].filter((e) => collect(e, () => [cutOff(e) ? 'cut' : undefined]).length);
		if (cut.length) await still();
		for (const e of cut) problems.push(...collect(e, () => [cutOff(e) ? 'Cut off text: ' + describe(e) : undefined]));
		problems.push(...collect('the title of the page', brokenTitle));
		for (const e of [root, ...root.querySelectorAll('*')]) problems.push(...collect(e, () => brokenWords(e)));
		problems.push(...collect('the colours', () => lostColours(root)));
		if (root.matches('dialog')) problems.push(...collect('the sides of the sheet', () => offSheet(root)));
		if (root === document.body) {
			problems.push(
				...collect('the end of the page', endOutOfReach),
				...(await barUnderWindow()),
				...collect('the tab bar', tabNames),
				...collect('what is fixed', () => adrift(bareBox)),
				...(await headingsCovered()),
				...collect('the squares of a grid', () => deadSquares(root))
			);
		}
	} finally {
		scrollWindow(home);
	}
	return [...new Set([...problems, ...couldNotRead()])];
}
