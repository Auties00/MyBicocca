import type { Attachment } from 'svelte/attachments';
import { barsCover, onBarsUnpinned } from './shellBars.ts';
import { onViewportChange, pinchScale } from './viewport.ts';

/**
 * The least of the page a bar pinned over it must leave in sight, as the library's booking bar
 * leaves (LibraryPage.svelte's dock, in CSS: 160 px between the bars, or it is not pinned).
 */
export const STICKY_ROOM = 160;

/**
 * How much more than STICKY_ROOM it takes to pin a bar again once unpinned: at the limit a pixel of
 * the browser's own bars, or a viewport rounded differently, does not send it back and forth.
 */
export const REPIN_MARGIN = 24;

/** Whether a bar `bar` px high leaves less than STICKY_ROOM of `visible` px, less what the shell's bars cover. */
export function leavesTooLittle(visible: number, covered: number, bar: number): boolean {
	return visible - covered - bar < STICKY_ROOM;
}

/**
 * Whether the bar is to be unpinned, from whether it is now: unpinned below STICKY_ROOM, pinned again
 * only from STICKY_ROOM + REPIN_MARGIN. What it is decided by does not depend on the state: unpinned
 * or pinned, the bar keeps its height and its place in the page's flow, and the visible area and the
 * shell's bars are what they were.
 */
export function stayUnpinned(
	unpinned: boolean,
	visible: number,
	covered: number,
	bar: number
): boolean {
	const spare = visible - covered - bar;
	return unpinned ? spare < STICKY_ROOM + REPIN_MARGIN : spare < STICKY_ROOM;
}

/**
 * A bar that floats pinned over the page's end (`position: sticky` or `fixed`: the assignment's "Salva
 * bozza" and "Invia per la valutazione", a form's "Avanti") stays pinned only while the page keeps
 * STICKY_ROOM in sight beside it. On a screen too low for that (a phone on its side, a large text size
 * that wraps the bar's buttons, the keyboard up) it would cover what it floats over, the field being
 * written in among it: it is marked `data-unpinned`, and its style stands it at the page's end instead.
 * Judged by the height really free, the visible area less the shell's bars and the bar itself, followed
 * as any changes; never by the device. A sticky element keeps its place in the flow (what keeps a fixed
 * one's room goes as it comes), so the change moves nothing of the page: the line being written in the
 * field above stays where it is, only the bar is drawn elsewhere (over the page's end, or at it).
 * `gap`: what the bar keeps free under it, pinned (the assignment's 16 px), counted with it as the
 * library's dock counts its own.
 */
export function pinIfRoom(gap = 0): Attachment<HTMLElement> {
	return (bar) => attach(bar, gap);
}

function attach(bar: HTMLElement, gap: number) {
	/** What keeps room for the bar beside it reads the mark here: :has() is not in every browser supported. */
	const around = bar.parentElement;
	const follow = () => {
		// Zoomed in with two fingers, the visible part is a window panned over the page: left as it
		// is, or the bar would leave and come back as the person pans to it.
		if (pinchScale() > 1) return;
		const visible = window.visualViewport?.height ?? window.innerHeight;
		const unpinned = bar.hasAttribute('data-unpinned');
		const next = stayUnpinned(unpinned, visible, barsCover(), bar.offsetHeight + gap);
		if (next === unpinned) return;
		bar.toggleAttribute('data-unpinned', next);
		around?.toggleAttribute('data-bar-unpinned', next);
	};
	follow();
	const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(follow);
	resize?.observe(bar);
	const stop = onViewportChange(follow);
	const stopBars = onBarsUnpinned(follow);
	window.addEventListener('resize', follow);
	return () => {
		resize?.disconnect();
		stop();
		stopBars();
		around?.removeAttribute('data-bar-unpinned');
		window.removeEventListener('resize', follow);
	};
}
