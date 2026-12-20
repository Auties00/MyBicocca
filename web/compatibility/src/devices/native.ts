// Placeholder until the Android device module writes it; the iOS one uses it as declared here.
// Native taps on phones: the page paints three marker pixels (MARKERS in src/page/contract.ts) on
// the control; these find them in a screenshot, so a tap goes where the control is drawn, not where
// the layout says it should be.
import type { Point } from './device.ts';

/**
 * Where the markers are in a PNG screenshot: the middle one, in screenshot pixels, or null.
 * `near` narrows the search to a box around a predicted point first (then the whole screen).
 */
export function findMarkers(png: Buffer, near?: { at: Point; radius: number }): Point | null {
	void png;
	void near;
	throw Error('Not written yet');
}

/** Whether no marker pixel is left anywhere in the screenshot. */
export function markersGone(png: Buffer): boolean {
	void png;
	throw Error('Not written yet');
}
