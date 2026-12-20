// Placeholder until the Android device module writes it; the iOS one uses it as declared here.
// Native taps on phones: the page paints three marker pixels (MARKERS in src/page/contract.ts) on
// the control; these find them in a screenshot, so a tap goes where the control is drawn, not where
// the layout says it should be.
import type { Point } from './device.ts';

/** What a search for the markers found. The reasons feed the step's error message. */
export type Markers =
	| { found: Point }
	| { missing: true; screen: { width: number; height: number } }
	/** Some colours seen, not all three in a column: something covers part of the control. */
	| { covered: true; seen: number }
	/** More than one set: the screenshot holds two copies of the control. */
	| { ambiguous: true; count: number };

/**
 * Searches a PNG screenshot for the markers. `near` narrows the search to a box around the predicted
 * point first, then the whole screen.
 */
export function findMarkers(png: Buffer, near?: { at: Point; radius: number }): Markers {
	void png;
	void near;
	throw Error('Not written yet');
}

/** Whether no marker pixel is left anywhere in the screenshot. */
export function markersGone(png: Buffer): boolean {
	void png;
	throw Error('Not written yet');
}
