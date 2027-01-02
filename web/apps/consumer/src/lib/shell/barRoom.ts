import { leastWindow, onLeastWindow } from '#lib/ui/leastWindow.ts';
import { barsTake, shellBars } from '#lib/ui/shellBars.ts';
import { onStickyStrip, stickyStripHeight } from '#lib/ui/stickyStrip.ts';

/** Fewer lines of the page's text than this between the bars, and they no longer stay over it. */
export const LEAST_LINES = 3;

/**
 * How much more it takes to pin the bars again: at the limit a pixel of the browser's own bars, or a
 * height rounded differently, does not send them back and forth.
 */
export const REPIN_MARGIN = 24;

/** How long the keyboard may take to go once a field loses the focus. */
export const KEYBOARD_LEAVES_MS = 600;

/**
 * The page's height, what its bars take of it, a line of its text, and the height a sheet over it asks
 * for, in px.
 */
export interface BarRoom {
	page: number;
	bars: number;
	line: number;
	sheet?: number;
}

/**
 * Whether the bars are to be unpinned, from whether they are now. By the room they leave, never by the
 * window's height alone: the top bar grows with a long title in large text, a course adds its tabs, and
 * the lines are taller. Zoomed to 300%, an iPhone SE on its side is 125 px high and its bars left 9.
 * Or where a sheet over the page has no room for its heading (the month's agenda).
 */
export function leaveTooLittle(
	unpinned: boolean,
	{ page, bars, line, sheet = 0 }: BarRoom
): boolean {
	return page - (unpinned ? REPIN_MARGIN : 0) < Math.max(bars + LEAST_LINES * line, sheet);
}

/**
 * As they are, pinned or not. `clientHeight` is the page's height with the browser's own bars out,
 * which does not change as they come and go, nor with a pinch.
 */
function measure(): BarRoom {
	return {
		page: document.documentElement.clientHeight,
		bars: barsTake() + stickyStripHeight(),
		line: parseFloat(getComputedStyle(document.body).lineHeight) || 24,
		sheet: leastWindow()
	};
}

/** A field that brings up a keyboard has the focus. */
const editing = () => {
	const field = document.activeElement;
	if (!field?.matches('input, textarea, select, [contenteditable]')) return false;
	return !['checkbox', 'radio', 'range', 'file', 'button', 'submit'].includes(
		field.getAttribute('type') ?? ''
	);
};

/**
 * Tells `tell` whether the shell's bars are to be unpinned, at once and whenever it changes. While a
 * field is being filled in, and until the keyboard is gone, it stays as it was: Firefox and Chrome
 * before 108 shrink the page for the keyboard, and what the bars do then is `barsAside`'s to say. A
 * keyboard never changes the width: zoomed or turned meanwhile, the page is looked at all the same.
 * `check` looks again, for what changes without the window: a bar that arrives or leaves.
 */
export function followBarRoom(tell: (unpinned: boolean) => void) {
	let unpinned: boolean | undefined;
	let leaving: ReturnType<typeof setTimeout> | undefined;
	let width = 0;
	let watched: HTMLElement | null = null;
	const check = () => {
		const bar = shellBars().top;
		if (bar !== watched) {
			grown.disconnect();
			if (bar) grown.observe(bar);
			watched = bar;
		}
		const typing = leaving !== undefined || editing();
		if (unpinned !== undefined && typing && window.innerWidth === width) return;
		width = window.innerWidth;
		const next = leaveTooLittle(unpinned ?? false, measure());
		if (next !== unpinned) tell((unpinned = next));
	};
	const grown = new ResizeObserver(check);
	const left = () => {
		clearTimeout(leaving);
		leaving = setTimeout(() => {
			leaving = undefined;
			check();
		}, KEYBOARD_LEAVES_MS);
	};
	check();
	const stopStrips = onStickyStrip(check);
	const stopSheets = onLeastWindow(check);
	window.addEventListener('resize', check);
	document.addEventListener('focusout', left);
	const stop = () => {
		clearTimeout(leaving);
		grown.disconnect();
		stopStrips();
		stopSheets();
		window.removeEventListener('resize', check);
		document.removeEventListener('focusout', left);
	};
	return { check, stop };
}
