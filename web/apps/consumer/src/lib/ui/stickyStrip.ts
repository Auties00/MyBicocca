import type { Attachment } from 'svelte/attachments';

// A registry of the strips mounted, never rendered.
const strips = new Set<HTMLElement>();
let observer: ResizeObserver | undefined;
const listeners = new Set<() => void>();

/** The height of the tallest strip mounted, 0 with none. */
export function stickyStripHeight(): number {
	return Math.max(0, ...[...strips].map((strip) => strip.offsetHeight));
}

/** Calls `listener` as a strip comes, goes or changes height, until the function returned is called. */
export function onStickyStrip(listener: () => void): () => void {
	listeners.add(listener);
	return () => void listeners.delete(listener);
}

/** The tallest strip mounted, as the root's `--sticky-strip`; none, and it is gone. */
function declare() {
	const root = document.documentElement;
	const height = stickyStripHeight();
	if (height) root.style.setProperty('--sticky-strip', `${height}px`);
	else root.style.removeProperty('--sticky-strip');
	for (const listener of listeners) listener();
}

/**
 * A strip that sticks under the top bar (a course's tabs, the catalog's search) declares its height
 * here, and the page's scroll padding (base.css) keeps clear of it: what the keyboard's focus, a
 * link's anchor or `scrollIntoView` brings into view stops below the strip instead of under it.
 * Shift+Tab up a course's open sections left 12 controls under its tabs at the root's padding alone
 * (64 px, the top bar's), in Chrome. The tallest strip mounted counts; its height follows the strip.
 */
export const stickyStrip: Attachment<HTMLElement> = (strip) => {
	observer ??= new ResizeObserver(declare);
	strips.add(strip);
	observer.observe(strip);
	declare();
	return () => {
		strips.delete(strip);
		observer?.unobserve(strip);
		declare();
	};
};
