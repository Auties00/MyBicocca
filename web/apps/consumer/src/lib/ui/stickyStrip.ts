import type { Attachment } from 'svelte/attachments';

// The strips mounted, and whether the page's scroll padding keeps clear of each; never rendered.
const strips = new Map<HTMLElement, boolean>();
let observer: ResizeObserver | undefined;
const listeners = new Set<() => void>();

const tallest = (some: HTMLElement[]) => Math.max(0, ...some.map((strip) => strip.offsetHeight));

/** The height of the tallest strip mounted, 0 with none. */
export const stickyStripHeight = () => tallest([...strips.keys()]);

/** Calls `listener` as a strip comes, goes or changes height, until the function returned is called. */
export function onStickyStrip(listener: () => void): () => void {
	listeners.add(listener);
	return () => void listeners.delete(listener);
}

/** The tallest strip to keep clear of, as the root's `--sticky-strip`; none, and it is gone. */
function declare() {
	const root = document.documentElement;
	const height = tallest([...strips].flatMap(([strip, clear]) => (clear ? strip : [])));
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
export const stickyStrip: Attachment<HTMLElement> = (strip) => put(strip, true);

/**
 * A strip of filters (PageHeader's): counted in the room the shell's bars leave (barRoom.ts), and not
 * in the scroll padding. Its own filters stand inside that padding, so the page would scroll up by
 * 265 px as one takes the focus, in Chrome. So for any strip always over a list, as the grip of the
 * map's sheet.
 */
export const filterStrip: Attachment<HTMLElement> = (strip) => put(strip, false);

function put(strip: HTMLElement, clear: boolean) {
	observer ??= new ResizeObserver(declare);
	strips.set(strip, clear);
	observer.observe(strip);
	declare();
	return () => {
		strips.delete(strip);
		observer?.unobserve(strip);
		declare();
	};
}
