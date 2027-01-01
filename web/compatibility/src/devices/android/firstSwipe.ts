// A fresh Chrome on Android may lose the first swipe since it started: the page gets pointerdown, at most one
// pointermove and pointercancel within a few milliseconds, though Android has handed the touch over to
// Chrome's own surface as it does with every touch ("input_cancel … transferring touch from this window to
// another window"). Seen on simulated phones only, never on a real one: 5 of 8 fresh starts on the day view
// (CI run 51863140669), and 3 of 6 on a page with none of the app's code, 1 of 4 after a tap first, 1 of 4
// after a wait (CI run 51865018948). It is Chrome's, not the app's, and neither a tap nor waiting prevents it.

/** A finger's gesture as the page saw it (page/inputLog.ts `gestures`), in ms from the page's start. */
export interface Gesture {
	down: number;
	moves: number;
	cancel?: number;
	up?: number;
	scrolled: boolean;
}

/** The most a cancel of Chrome's own lies after the pointerdown; seen at 0 to 6 ms. */
export const CHROME_CANCEL_MS = 10;

/**
 * Whether a swipe is the one Chrome loses: in Chrome only, the first swipe since the browser started, the
 * page saying pointercancel within CHROME_CANCEL_MS of the pointerdown, with at most one move, before any
 * pointerup, and nothing scrolled. Any other lost swipe is the page's or the app's, and fails as it is.
 */
export function chromeLostFirstSwipe(gesture: Gesture | null | undefined, first: boolean, browser: string): boolean {
	if (browser !== 'chrome' || !first || !gesture) return false;
	if (gesture.cancel === undefined || gesture.up !== undefined) return false;
	return gesture.cancel - gesture.down <= CHROME_CANCEL_MS && gesture.moves <= 1 && !gesture.scrolled;
}

/**
 * A swipe as the device makes it: once, and where Chrome lost it as the first since it started
 * (`chromeLostFirstSwipe`), once more from the same start, said through `note`. Lost that way again, it
 * fails; any other swipe, lost or not, is left to the scenario.
 */
export async function swipeOnceMore(o: {
	first: boolean;
	browser: string;
	swipe: () => Promise<void>;
	gesture: () => Promise<Gesture | null>;
	note: (line: string) => void;
}): Promise<void> {
	await o.swipe();
	if (!o.first || o.browser !== 'chrome') return;
	const gesture = await o.gesture();
	if (!chromeLostFirstSwipe(gesture, true, o.browser)) return;
	o.note(`Chrome cancelled the first swipe since it started (pointercancel ${gesture!.cancel! - gesture!.down} ms after pointerdown, ${gesture!.moves} move): made once more from the same start`);
	await o.swipe();
	const again = await o.gesture();
	if (chromeLostFirstSwipe(again, true, o.browser))
		throw Error(`Chrome cancelled the first swipe twice (pointercancel ${again!.cancel! - again!.down} ms after pointerdown the second time)`);
}
