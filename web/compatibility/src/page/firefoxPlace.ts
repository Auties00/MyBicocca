// Firefox on Android drawing the page at one place and telling it of another, and what puts the two together.
import { scrollWindow } from './dom.ts';

/** Whether the engine is Firefox's own: the others, Firefox on iOS among them, say "like Gecko". */
export const FIREFOX = /\bGecko\//.test(navigator.userAgent);

/**
 * Puts Firefox's two places of one page together, as a finger's touch does, and says so. The keyboard gone, it can
 * go on drawing the page where the visible part stood, and tell the page's scripts of another place until someone
 * touches it: "Usa un distributore" by the page's word under the top bar, on the screen behind it, and the touch
 * moved the page before the click (Firefox 144 on Android 15, 63 to 80 px, CI run 52878852159). Only where all of
 * the page's width and height shows: a page enlarged, or over a keyboard, has two places by right.
 */
export function onePlace(): { scrollY: number; pageTop: number } | null {
	const v = window.visualViewport;
	if (!FIREFOX || !v || v.height < innerHeight - 1 || v.width < innerWidth - 1 || Math.abs(v.pageTop - scrollY) <= 1) return null;
	const was = { scrollY: Math.round(scrollY), pageTop: Math.round(v.pageTop) };
	scrollWindow({ top: v.pageTop });
	return was;
}

/** How long the page's place must stay the same: Firefox corrected it up to 572 ms after a script's scroll. */
const PLACE_STILL = 800;

/** How long that is waited for. */
const PLACE_WAIT = 3000;

/**
 * Waits until Firefox has the page at one place for good, and says where it went meanwhile. At a page's end a
 * script may scroll it further than its toolbar leaves room for: the page then tells of that place, is drawn at
 * another, and goes back to it a moment later, by the toolbar's height (122 to 65 px, 349 to 286, 279 to 205).
 * What was read in between is no longer true: marks and presses were judged by it, and a page that had long stood
 * still "moved before the press" (Firefox 128 to 162 on Android 9 to 15, CI run 53017330283). Only at such an end,
 * or where the two places differ; null where there was nothing to wait for, or nothing moved.
 */
export async function onePlaceStill(): Promise<{ from: number; to: number; ms: number; still: boolean } | null> {
	const v = window.visualViewport;
	if (!FIREFOX || !v || v.height < innerHeight - 1 || v.width < innerWidth - 1) return null;
	const apart = () => Math.abs(v.pageTop - scrollY) > 1;
	const end = document.documentElement.scrollHeight;
	if (!apart() && (scrollY <= 0 || scrollY + Math.max(innerHeight, v.height) < end - 1)) return null;
	const start = performance.now();
	const from = Math.round(scrollY);
	let [told, drawn, since] = [scrollY, v.pageTop, start];
	let moved = apart();
	let now = start;
	while (now - start < PLACE_WAIT && (now - since < PLACE_STILL || apart())) {
		await new Promise((done) => setTimeout(done, 50));
		now = performance.now();
		if (Math.abs(scrollY - told) <= 1 && Math.abs(v.pageTop - drawn) <= 1) continue;
		[told, drawn, since] = [scrollY, v.pageTop, now];
		moved = true;
	}
	return moved ? { from, to: Math.round(scrollY), ms: Math.round(since - start), still: !apart() && now - since >= PLACE_STILL } : null;
}
