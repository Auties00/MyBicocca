// Whether a finger reaches a control, scrolled to where a person would scroll it: the audit's main question (audit.ts).
import { belongs, type Control, describe, reveal, scrollWindow, styleOf, visibleOffset } from './dom.ts';
import type { AuditFinding, Place } from './findings.ts';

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
export let stillClear: (() => boolean) | undefined;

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
 * MIN_PART high; the audit names it (`narrow-strip`).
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
export function sticks(e: Element) {
	for (let a: Element | null = e; a; a = a.parentElement) if (styleOf(a).position === 'sticky') return true;
	return false;
}

const place = (r: { left: number; top: number; width: number; height: number }): Place => ({ x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) });

/** Scrolls a control into view and says what keeps a finger from it, if anything. */
export function look(
	e: Control,
	target: Element,
	explain = false,
	block: ScrollLogicalPosition = 'center'
): (AuditFinding & { rule: 'out-of-reach' | 'covered' | 'narrow-strip' }) | undefined {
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
		return { rule: 'out-of-reach', at: describe(e), place: place(r), shown: place(v), scrolled: Math.round(scrollY) };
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
		return r.width < MIN_PART ? { rule: 'narrow-strip', at: describe(e), width: Math.round(r.width) } : undefined;
	// Where it was and how far the page could go, the first time: what cannot be scrolled clear.
	const where = explain
		? {
				y: Math.round(y),
				of: Math.round(v.height),
				scrolled: Math.round(scrollY),
				furthest: document.documentElement.scrollHeight - innerHeight,
				top: hit ? Math.round(hit.getBoundingClientRect().top) : undefined
			}
		: undefined;
	return { rule: 'covered', at: describe(e), by: hit ? describe(hit) : undefined, where };
}
