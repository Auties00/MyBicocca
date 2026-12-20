// Whether a page is restored after turning the device and back: two viewport screenshots compared
// with pixelmatch. For the suite's turning scenarios; anti-aliased pixels do not count, since text is
// never drawn twice in exactly the same way.
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

/** Below this share of pixels a difference is noise: a caret, a loading bar. */
export const NOTICEABLE = 0.002;

export interface Restored {
	/** Whether the page looks as before, within `noticeable`. */
	same: boolean;
	/** The share of pixels that differ, from 0 to 1; 1 when the sizes differ. */
	share: number;
	/** The pictures were of different sizes (the page did not come back to its width). */
	otherSize: boolean;
	/** The page after, pale, with what changed in red; absent when the sizes differ. */
	picture?: Buffer;
}

export function restored(before: Buffer, after: Buffer, options: { threshold?: number; noticeable?: number } = {}): Restored {
	const a = PNG.sync.read(before);
	const b = PNG.sync.read(after);
	if (a.width !== b.width || a.height !== b.height) return { same: false, share: 1, otherSize: true };
	const out = new PNG({ width: a.width, height: a.height });
	const changed = pixelmatch(a.data, b.data, out.data, a.width, a.height, {
		threshold: options.threshold ?? 0.1,
		includeAA: false,
		diffColor: [214, 20, 48],
		alpha: 0.3
	});
	const share = changed / (a.width * a.height || 1);
	return { same: share < (options.noticeable ?? NOTICEABLE), share, otherSize: false, picture: PNG.sync.write(out) };
}
