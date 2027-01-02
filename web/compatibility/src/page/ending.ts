// What the layout audit says of a page's end: its last words can be scrolled to, clear of every bar (audit.ts).
import { collect, describe, frames, ownText, pause, scrollWindow, shown, styleOf } from './dom.ts';
import type { AuditFinding } from './findings.ts';
import { fixedPart, uncut } from './fixed.ts';

/** Where the part of an element that its boxes let show ends: a list that scrolls in a box ends with it. */
function shownEnd(e: Element, main: Element) {
	let end = e.getBoundingClientRect().bottom;
	for (let p = e.parentElement; p && p !== main; p = p.parentElement)
		if (styleOf(p).overflowY !== 'visible') end = Math.min(end, p.getBoundingClientRect().bottom);
	return end;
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
export function* endOutOfReach(): Generator<AuditFinding> {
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
	const hidden = (): 'under the tab bar' | 'cut off' | undefined => {
		const r = last!.getBoundingClientRect();
		if (r.bottom > bar!.getBoundingClientRect().top + 1) return 'under the tab bar';
		const left = uncut(r, last!.parentElement!, main);
		return left.width > 1 && left.height < 0.6 * Math.min(r.height, 16) ? 'cut off' : undefined;
	};
	const how = bar && last && html.scrollHeight > innerHeight + 1 ? atEnds(last, hidden) : undefined;
	if (how) yield { rule: 'end-hidden', at: describe(last!), how };
	const over = last && !how ? atEnds(last, () => barOver(last)) : undefined;
	if (over) yield { rule: 'end-under-bar', at: describe(last!), by: describe(over) };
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
function* endsBefore(texts: Element[], main: Element, end: number): Generator<AuditFinding> {
	let lowest: Element | undefined;
	let most = 1;
	for (const e of texts) {
		const past = shownEnd(e, main) - end;
		if (past > most) [lowest, most] = [e, past];
	}
	if (lowest) yield { rule: 'ends-early', at: describe(lowest), past: Math.round(most) };
}

/** What a finger left at the window's foot (`endAsLeft`), in CSS pixels. */
export interface LeftAtEnd {
	scrolled: number;
	/** What the browser's own bar keeps of the window. */
	kept: number;
	/** The lowest text or control under a bar of the page, and by how much. */
	under?: { at: string; by: string; px: number };
}

/**
 * The page's end where a finger left it: nothing is scrolled here, for a script comes further than a finger in
 * Firefox with a bar that stays. Any bar of the page counts that stands at the window's foot, fixed or sticky.
 */
export function endAsLeft(): LeftAtEnd {
	const probe = document.createElement('div');
	probe.style.cssText = 'position:absolute;visibility:hidden;height:100lvh';
	document.documentElement.append(probe);
	const kept = Math.round(probe.getBoundingClientRect().height - innerHeight);
	probe.remove();
	const left: LeftAtEnd = { scrolled: Math.round(scrollY), kept };
	const main = document.querySelector('main');
	if (!main) throw Error('The page has no <main>: nothing to look at the end of');
	const barOf = (e: Element | null) => {
		for (let a = e; a && !a.contains(main); a = a.parentElement) if (/fixed|sticky/.test(styleOf(a).position)) return a;
		return undefined;
	};
	const bars = new Set<Element>();
	for (const up of [6, 30, 60])
		for (let x = 0.05; x < 1; x += 0.1) {
			const bar = barOf(document.elementFromPoint(innerWidth * x, innerHeight - up));
			if (bar && bar.getBoundingClientRect().height < 0.6 * innerHeight) bars.add(bar);
		}
	const items = [...textsOf(main), ...[...main.querySelectorAll('a,button,label')].filter(shown)].filter((e) => !barOf(e));
	for (const bar of bars) {
		const over = bar.getBoundingClientRect();
		for (const e of items) {
			const r = e.getBoundingClientRect();
			const px = Math.round(shownEnd(e, main) - over.top);
			if (px > 1 && px > (left.under?.px ?? 0) && shownEnd(e, main) > r.top && r.right > over.left && r.left < over.right)
				left.under = { at: describe(e), by: describe(bar), px };
		}
	}
	return left;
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
export async function barUnderWindow(): Promise<AuditFinding[]> {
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
