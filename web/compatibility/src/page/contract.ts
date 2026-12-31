// What the device layer needs from the page's code. src/page/index.ts exports `api`, an object that
// satisfies PageCore and adds every check the suite calls, and `PageApi = typeof api`: both are
// contracts. The bundle (src/site/bundle.ts) makes `api` into `window.__ci` in every document,
// including the suite's own pages; Device.call reaches it by name, so nothing is ever sent as source
// text and helpers are shared freely. Arguments and results are JSON.
//
// Only types and constants here: imported by Node code and by the page's code alike.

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
	scrollX: number;
	scrollY: number;
}

/**
 * What `seek` found: one control marked with `data-ci-target`, or why there is none. `busy`: the
 * control is busy with what it started, or is in a part of the page still changing (`aria-busy` on
 * it or around it), or is a dialog on its way out (open, but `inert`), or a view transition covers the
 * page; these end by themselves, unlike `disabled`.
 */
/**
 * The part of the window that shows, from its top to its bottom in the top document's CSS pixels, as
 * the screen showed it: iOS 15 gives the page a wrong offset for it while the keyboard is up.
 */
export type Band = [top: number, bottom: number];

export type Sought = 'found' | 'missing' | 'disabled' | 'busy';

/**
 * Where `seek` looks: by default the page's own document, then its same-origin frames (a sign-in page
 * mirrored into one) when the page has no match; `page`, the page's own document only; any other
 * value, the documents of the same-origin iframes that CSS selects.
 */
export type Within = 'page' | (string & {});

export interface PageCore {
	/**
	 * Finds the control a step is about as a person would (visible, enabled, in reach; scrolled
	 * clear of bars that cover it), and marks it with `data-ci-target`, clearing any older mark.
	 */
	seek(what: { css: string; text?: string; within?: Within }): Sought;
	/** The marked control's box and the viewport, or null when nothing is marked. */
	target(): { rect: Rect; viewport: Viewport } | null;
	/**
	 * Draws the three marker pixels on the marked control, then waits two frames; returns where they
	 * are down the page (the top document's CSS pixels). `whole`: over the whole control, the screen to
	 * say what of it shows; a band, the part of the window the screen showed (top and bottom in those
	 * pixels), in place of the page's own visible part, for this mark and `aimed`.
	 */
	paint(whole?: boolean | Band): Promise<number[]>;
	/** Removes the markers and restores the control's own style. */
	erase(): void;
	/**
	 * What the page says a finger meets where the marked control is to be pressed (the middle of the
	 * column `paint` marked): null when it is the control, inside it or its label; else what it is.
	 */
	aimed(): string | null;
	/** The page's address. */
	url(): string;
}

/** The colours `paint` uses, top to bottom: what native taps look for in a screenshot. */
export const MARKERS = ['#ff00a5', '#00ff6d', '#4600ff'] as const;
/** The colour of the line `paint` draws with the marks for a caller that asks whether the screen has caught up. */
export const LINE = '#b4ff00';

/** The side of a mark that places the page in a picture (page/drawn.ts `placeMarks`), in CSS px. */
export const PLACE_MARK = 12;
/** The attribute `seek` sets. */
export const TARGET = 'data-ci-target';
