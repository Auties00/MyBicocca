// The layout audit. Scrolls to every control a student can use and checks that a finger would reach
// it there, that the page does not overflow sideways, that no word is split over lines, that no text
// is cut off without an ellipsis, and that the end of the page is not under the tab bar.
import {
	belongs,
	CONTROLS,
	describe,
	frames,
	overflow,
	ownText,
	pause,
	pressedFor,
	popped,
	reveal,
	scrollWindow,
	shown,
	splits,
	styleOf,
	topLayer,
	type Control
} from './dom.ts';

/** The part of the page a person sees. Zoomed in, the rest is a pan away: the page's own window counts. */
function view() {
	const vv = window.visualViewport;
	return vv && vv.width > innerWidth - 2
		? { left: vv.offsetLeft, top: vv.offsetTop, width: vv.width, height: vv.height }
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

/** Scrolls a control into view and says what keeps a finger from it, if anything. */
function look(e: Control, target: Element, explain = false): string | undefined {
	reveal(target, 'center', 'center');
	const boxes = [...target.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
	if (!boxes.length) return undefined;
	const v = view();
	const r = boxes.sort((a, b) => b.width * b.height - a.width * a.height)[0];
	const left = Math.max(r.left, v.left),
		right = Math.min(r.right, v.left + v.width),
		top = Math.max(r.top, v.top),
		bottom = Math.min(r.bottom, v.top + v.height);
	if (right - left < Math.min(r.width, 24) - 1 || bottom - top < Math.min(r.height, 24) - 1)
		return 'Cannot be scrolled into view: ' + describe(e);
	const x = (left + right) / 2,
		y = (top + bottom) / 2;
	const hit = document.elementFromPoint(x, y);
	if (belongs(hit, target) || belongs(hit, e)) return undefined;
	// A larger control may hold smaller ones of its own: look for any spot that still works.
	const spots = [0.08, 0.25, 0.75, 0.92].flatMap((f) => [
		[left + (right - left) * f, y],
		[x, top + (bottom - top) * f]
	]);
	if (spots.some(([a, b]) => belongs(document.elementFromPoint(a, b), target))) return undefined;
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
	return e.scrollWidth > e.clientWidth + 2 || e.scrollHeight > e.clientHeight + 4;
}

/** Whether the last text of the page can be scrolled clear of the phone's tab bar. */
function endUnderBar(): string | undefined {
	const html = document.documentElement;
	scrollWindow({ top: html.scrollHeight });
	const bar = [...document.querySelectorAll('[data-shell-tabbar]')].find(shown);
	const main = document.querySelector('main');
	if (!bar || !main || html.scrollHeight <= innerHeight + 1) return undefined;
	const texts = [...main.querySelectorAll('*')].filter(
		(e) =>
			shown(e) &&
			!/fixed|sticky/.test(styleOf(e).position) &&
			// What a fixed sheet holds (the agenda over the month) is the sheet's, not the page's end.
			!e.closest('[data-no-pull]') &&
			ownText(e) &&
			!e.closest('dialog,[popover],.maplibregl-map')
	);
	const last = texts.pop();
	if (last && last.getBoundingClientRect().bottom > bar.getBoundingClientRect().top + 1)
		return 'The end of the page stays under the tab bar: ' + describe(last);
	return undefined;
}

/**
 * Every problem of the layout in the top layer, or in `scope`, or in the page when nothing is open.
 * Scrolls as it goes and scrolls back where it started.
 */
export async function audit(scope?: string): Promise<string[]> {
	const problems: string[] = [];
	const root = scope ? document.querySelector(scope) : (topLayer()?.element ?? document.body);
	if (!root) return ['Missing ' + scope];
	const wide = sideways();
	if (wide) problems.push(wide);
	const home = { left: scrollX, top: scrollY };
	try {
		const handle = [...root.querySelectorAll('button.handle[aria-expanded]')].find(shown);
		const sheet = handle?.closest('.sheet');
		const expanded = handle?.getAttribute('aria-expanded') === 'true';
		const later: [Control, Element][] = [];
		for (const e of root.querySelectorAll<Control>(CONTROLS)) {
			if (e.disabled || e.type === 'hidden') continue;
			const popover = e.closest('[popover]');
			if (popover && !popped(popover)) continue;
			// The map pans: its pins pass under the panels, which is how a map works.
			if (e.closest('.maplibregl-map, .pin-layer')) continue;
			// For the keyboard only: it waits above the page until it has the focus.
			if (e.matches('.skip')) continue;
			// What a half-open sheet holds is reached by opening it, what it hides by closing it.
			if (sheet && e !== handle && sheet.contains(e) !== expanded) continue;
			// The fields a design draws itself are invisible: their label is what is pressed.
			const target = pressedFor(e);
			if (!shown(target)) continue;
			const found = look(e, target);
			if (found?.startsWith('Covered')) later.push([e, target]);
			else if (found) problems.push(found);
		}
		// A bar that follows the scroll learns of a jump a few frames late. What still covers a control
		// once the page has caught up covers it.
		for (const [e, target] of later) {
			look(e, target);
			await frames(2);
			await pause(150);
			const found = look(e, target, !problems.some((p) => p.startsWith('Covered')));
			if (found) problems.push(found);
		}
		const range = document.createRange();
		for (const e of root.querySelectorAll('*')) {
			if (!shown(e) || e.closest('svg, .maplibregl-map')) continue;
			if (splits(e, range)) problems.push('A word split over lines: ' + describe(e));
		}
		for (const e of root.querySelectorAll('*'))
			if (cutOff(e)) problems.push('Cut off text: ' + describe(e));
		if (root === document.body) {
			const under = endUnderBar();
			if (under) problems.push(under);
		}
	} finally {
		scrollWindow(home);
	}
	return [...new Set(problems)];
}
