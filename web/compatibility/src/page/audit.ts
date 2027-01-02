// The layout audit. Scrolls to every control a student can use and checks that a finger would reach
// it there, that the page does not overflow sideways, that no word is split over lines, that no text
// is cut off without an ellipsis, that the tab bar's names stand whole, all four or none, that no
// button is off the side of its sheet, that an open menu lies on top, that the end of the page is not
// under the tab bar, that what is fixed stays in the window, that what is sticky follows a box that
// scrolls, that nothing fixed lies over the heading of another fixed part or cuts the lines by it, and
// that a small calendar day answers a tap anywhere in its square.
import { collect, type Control, CONTROLS, couldNotRead, describe, drawn, frames, notRead, ownText, pause, POPOVERS, popped, pressedFor, scrollWindow, shown, splits, still, styleOf, topLayer } from './dom.ts';
import { lostColours } from './colours.ts';
import type { AuditFinding } from './findings.ts';
import { brokenTitle, brokenWords } from './words.ts';
import { sideways, widerThanShown } from './width.ts';
import { look, sticks, stillClear } from './reach.ts';
import { barUnderWindow, endOutOfReach } from './ending.ts';
import { adrift, headingsCovered, same } from './fixed.ts';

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
function held(e: Element): AuditFinding | undefined {
	if (styleOf(e).position !== 'sticky' || !shown(e)) return undefined;
	const box = scroller(e);
	return box && styleOf(box).overflowX === 'hidden' && styleOf(box).overflowY === 'hidden'
		? { rule: 'sticks-to-still-box', at: describe(e) }
		: undefined;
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
function* tabNames(): Generator<AuditFinding> {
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
			yield { rule: 'tab-out', at: describe(tab) };
		if (!read && !tab.getAttribute('aria-label'))
			yield { rule: 'tab-unnamed', at: describe(tab) };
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
			yield { rule: 'tab-cut', at: describe(tab) };
	}
	if (drawn.length && missing.length)
		yield { rule: 'tabs-mixed', unnamed: missing.map(describe) };
}

/**
 * The controls a sheet or dialog leaves off its side. It scrolls down, and nothing says that it moves
 * sideways too: `look` brings such a button into view, a person does not know it is there (the menus of
 * the calendars' list, page zoom 300 % on iOS 26.5). What stands in a row made to be swept aside, or is
 * cut by a box of its own inside, is that box's.
 */
function* offSheet(sheet: Element): Generator<AuditFinding> {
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
				yield { rule: 'off-sheet', at: describe(e), left: Math.round(r.left - left), right: Math.round(r.right - left), of: box.clientWidth };
		}
		box.scrollLeft = at;
	}
}

/**
 * An open menu, or other popover (not a toast, not a tooltip), with something else on top at its middle. In browsers
 * without popovers of their own (Chrome before 114, Firefox before 125, Safari before 17) a menu opened in a
 * sheet lay under the sheet, and its button seemed to do nothing. One a dialog was opened from may stay
 * open beneath it.
 */
function menusUnder(): AuditFinding[] {
	const dialog = [...document.querySelectorAll('dialog[open]')].pop();
	return [...document.querySelectorAll(POPOVERS)].flatMap((menu): AuditFinding[] => {
		if (!popped(menu)) return [];
		const opener = menu.id && document.querySelector(`[aria-controls="${CSS.escape(menu.id)}"]`);
		if (dialog && !(opener && dialog.contains(opener))) return [];
		const r = menu.getBoundingClientRect();
		const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
		if (hit && menu.contains(hit)) return [];
		return [{ rule: 'menu-under', at: describe(menu), by: hit ? describe(hit) : undefined }];
	});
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
function* deadSquares(root: Element): Generator<AuditFinding> {
	for (const cell of root.querySelectorAll('[role="gridcell"]')) {
		const controls = cell.querySelectorAll<HTMLElement>(CONTROLS);
		const r = cell.getBoundingClientRect();
		if (controls.length !== 1 || !shown(cell) || r.width > SMALL_CELL || r.height > SMALL_CELL) continue;
		if (widened(controls[0]!)) continue;
		const c = controls[0]!.getBoundingClientRect();
		if (c.width < r.width * 0.8 || c.height < r.height * 0.8)
			yield { rule: 'dead-square', at: describe(controls[0]!), size: [Math.round(c.width), Math.round(c.height)], of: [Math.round(r.width), Math.round(r.height)] };
	}
}

/**
 * Every problem of the layout in the top layer, or in `scope`, or in the page when nothing is open.
 * Scrolls as it goes and scrolls back where it started. What it cannot read is a problem of its own,
 * beside all the others. `bareBox`: see `adrift`.
 */
export async function audit(scope?: string | null, bareBox = false): Promise<AuditFinding[]> {
	const problems: AuditFinding[] = [];
	const root = scope ? document.querySelector(scope) : (topLayer()?.element ?? document.body);
	if (!root) return [{ rule: 'missing', scope: String(scope) }];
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
				const found = look(e, target, !problems.some((p) => p.rule === 'covered' || p.rule === 'covered-again'), block);
				if (found) problems.push(drew ? found : { ...found, undrawn: true });
				if (stillClear) {
					await frames(2);
					await pause(150);
					if (!stillClear()) problems.push({ rule: 'covered-again', at: describe(e) });
				}
			} catch (error) {
				notRead(e, error);
			}
		}
		const range = document.createRange();
		const split = (e: Element) => shown(e) && !e.closest('svg, .maplibregl-map') && splits(e, range);
		for (const e of root.querySelectorAll('*'))
			problems.push(...collect(e, () => [split(e) ? { rule: 'split-word', at: describe(e) } as const : undefined]));
		// What moves is looked at again at rest: the scrolling above folds the page's round button to its icon and opens it
		// again, and its words were read half open (android-34-tablet-firefox-1, CI run 53129632384).
		const cut = [...root.querySelectorAll('*')].filter((e) => collect(e, () => [cutOff(e) ? 'cut' : undefined]).length);
		if (cut.length) await still();
		for (const e of cut) problems.push(...collect(e, () => [cutOff(e) ? { rule: 'cut-off', at: describe(e) } as const : undefined]));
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
	// Each once, and without the fields that are undefined: a driver may hand those over as null.
	return [...new Set([...problems, ...couldNotRead()].map(same))].map((finding) => JSON.parse(finding) as AuditFinding);
}
