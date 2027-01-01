import { createHash } from 'node:crypto';
import type { Markers, Seen } from '../native.ts';

/**
 * How long the screen may show the very same picture with no mark in it before the search stops
 * waiting for a new one: an emulator's screenshot can lag the page by seconds (the welcome page's
 * "Inizia" on API 36: the same nearly blank picture for 3 to 8 s, then the page drawn with its marks;
 * probe run 51894299618).
 */
export const SAME_PICTURE_MS = 10_000;
/**
 * How long a search waits for the screen to show the page as it is now, and a press for its erased marks
 * to go. While a spinner turns, Firefox on a slow emulator goes on moving it in the old picture and draws
 * the page's new state seconds later: the onboarding's courses had come and "Continua" was marked, and the
 * screen still showed the placeholders, each picture another one, for 5 s and more (Android 11 to 14, CI
 * run 52878852159). The marks went as late: 5 s after they were erased. 20 s were too few: the screen was
 * 16 to 30 s behind in twelve searches of three jobs, and one ended at 22 s with the page and its marks in the
 * film's last picture (CI run 53017330283).
 */
export const BEHIND_MS = 36_000;
/**
 * How long to leave the screen alone after the `n`th picture of the page as it was (ms). The screenshots
 * themselves keep the slow emulator from drawing: looked at twice a second it showed the old page for
 * 15 s, whatever the wait, and the new one 2 s after the last look (each time, CI run 52911311849).
 */
const rest = (n: number) => Math.min(n, 8) * 1000;
/** How many pictures a search looks at, new ones only while no mark is seen at all. */
export const TRIES = 6;

/** The screenshots of one marker search: whether each is the last one again, and since when. */
export class SamePicture {
	#last: string | undefined;
	#since = 0;

	/** Whether `png` is the picture before it again, and how long the screen has shown it (ms). */
	see(png: Buffer, now: number): { same: boolean; for: number } {
		const hash = createHash('sha1').update(png).digest('hex');
		const same = hash === this.#last;
		if (!same) {
			this.#last = hash;
			this.#since = now;
		}
		return { same, for: now - this.#since };
	}
}

/**
 * Looks for the marks in up to `TRIES` screenshots. A picture that is the last one again is no try
 * while no mark is seen at all (`missing`), until the screen has shown it `SAME_PICTURE_MS`; a covered
 * set counts as before. Nor is a picture a try that does not show the page as it is now (`current`: the
 * line drawn with the marks is not in it either), for `BEHIND_MS` from the first look: nothing in it can
 * say that the control is hidden. Gives what was found, how long the screen stood still where it did, and
 * how long it was behind: the caller's own second looks (the keyboard put away, a covered control lifted)
 * come after it.
 */
export async function seekMarkers(look: {
	shot: () => Promise<Buffer>;
	find: (png: Buffer) => Promise<Seen>;
	pause: (ms: number) => Promise<void>;
	now: () => number;
	checked?: () => void;
}): Promise<{ markers: Markers; frozen?: number; behind?: number }> {
	const pictures = new SamePicture();
	const start = look.now();
	let behind: number | undefined;
	let old = 0;
	let markers: Markers = { kind: 'missing', screen: { width: 0, height: 0 } };
	for (let tries = 0; tries < TRIES; ) {
		const png = await look.shot();
		const at = look.now();
		const seen = pictures.see(png, at);
		const found = await look.find(png);
		markers = found.markers;
		look.checked?.();
		if (!found.current) {
			behind = at - start;
			old++;
		}
		if (markers.kind === 'found' || markers.kind === 'ambiguous') return { markers, behind };
		if (markers.kind === 'missing' && seen.same) {
			if (seen.for >= SAME_PICTURE_MS) return { markers, frozen: seen.for, behind };
		} else if (found.current) tries++;
		else if (at - start >= BEHIND_MS) return { markers, behind };
		await look.pause(found.current ? 300 : rest(old));
	}
	return { markers, behind };
}

/**
 * Waits until the erased marks are off the screen, at most `BEHIND_MS`: how long that took, or null where
 * they stayed. After the fourth look the place is painted over once (`over`): Firefox on Android 12 took
 * them out of the page and left one on the screen until something else was drawn there.
 */
export async function marksOff(look: {
	gone: () => Promise<boolean>;
	over: () => Promise<void>;
	pause: (ms: number) => Promise<void>;
	now: () => number;
}): Promise<number | null> {
	const start = look.now();
	for (let tries = 1; ; tries++) {
		const at = look.now() - start;
		if (await look.gone()) return at;
		if (at >= BEHIND_MS) return null;
		if (tries === 4) await look.over();
		await look.pause(tries < 3 ? 200 : rest(tries - 2));
	}
}
