// What the device layer needs from the page's code. src/page/index.ts exports `api`, an object that
// satisfies PageCore and adds every other check the suite calls. The bundle (src/page/build.ts)
// makes it `window.__ci` in the page; Device.call reaches it by name, so nothing is ever sent as
// source text and helpers can be shared freely between functions.
//
// Only types here: this file is imported by Node code and by the page's code alike.

/** A rectangle in CSS pixels of the layout viewport, as getBoundingClientRect gives it. */
export interface Rect {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** How the page's CSS pixels map onto the screen, for native taps and swipes. */
export interface Viewport {
	innerWidth: number;
	innerHeight: number;
	devicePixelRatio: number;
	/** The visual viewport: what pinch zoom and an open keyboard leave visible. */
	visual: { offsetLeft: number; offsetTop: number; width: number; height: number; scale: number };
	/** The page's scroll position. */
	scrollX: number;
	scrollY: number;
}

/** What `seek` found: one control marked with `data-ci-target`, or why there is none. */
export type Sought = 'found' | 'missing' | 'disabled';

export interface PageCore {
	/**
	 * Finds the control a step is about, as a person would (visible, enabled, in reach; scrolled
	 * clear of bars that cover it), and marks it with `data-ci-target`. Clears any older mark.
	 */
	seek(what: { css: string; text?: string }): Sought;
	/** The marked control's box and the viewport, or null when nothing is marked. */
	target(): { rect: Rect; viewport: Viewport } | null;
	/** Draws the three coloured marker pixels on the marked control, after two frames. */
	paint(): Promise<void>;
	/** Removes the markers and restores the control's own style. */
	erase(): void;
	/** The page's address. */
	url(): string;
}

/** The colours `paint` uses, top to bottom: what native taps look for in a screenshot. */
export const MARKERS = ['#ff00a5', '#00ff6d', '#4600ff'] as const;
/** The attribute `seek` sets. */
export const TARGET = 'data-ci-target';
