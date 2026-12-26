import { createHash } from 'node:crypto';
import type { Markers } from '../native.ts';

/**
 * How long the screen may show the very same picture with no mark in it before the search stops
 * waiting for a new one: an emulator's screenshot can lag the page by seconds (the welcome page's
 * "Inizia" on API 36: the same nearly blank picture for 3 to 8 s, then the page drawn with its marks;
 * probe run 51894299618).
 */
export const SAME_PICTURE_MS = 10_000;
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
 * set counts as before. Gives what was found, and how long the screen stood still where it did: the
 * caller's own second looks (the keyboard put away, a covered control lifted) come after it.
 */
export async function seekMarkers(look: {
	shot: () => Promise<Buffer>;
	find: (png: Buffer) => Promise<Markers>;
	pause: () => Promise<void>;
	now: () => number;
	checked?: () => void;
}): Promise<{ markers: Markers; frozen?: number }> {
	const pictures = new SamePicture();
	let markers: Markers = { missing: true, screen: { width: 0, height: 0 } };
	for (let tries = 0; tries < TRIES; ) {
		const png = await look.shot();
		const seen = pictures.see(png, look.now());
		markers = await look.find(png);
		look.checked?.();
		if ('found' in markers || 'ambiguous' in markers) return { markers };
		if (!seen.same || !('missing' in markers)) tries++;
		else if (seen.for >= SAME_PICTURE_MS) return { markers, frozen: seen.for };
		await look.pause();
	}
	return { markers };
}
