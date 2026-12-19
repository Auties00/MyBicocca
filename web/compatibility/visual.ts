import { PNG } from 'pngjs';

/**
 * How much of a page looks different from its reference picture, from 0 to 1, with a picture that
 * marks where. A pixel counts only if nothing like it stands within one pixel of its old place: text
 * is not drawn twice in exactly the same way. Another size counts as entirely different.
 */
export function difference(before: Buffer, after: Buffer) {
	const a = PNG.sync.read(before),
		b = PNG.sync.read(after);
	if (a.width !== b.width || a.height !== b.height) return { share: 1 };
	const { width, height } = a;
	const out = new PNG({ width, height });
	const like = (i: number, j: number) =>
		Math.abs(a.data[i] - b.data[j]) < 26 &&
		Math.abs(a.data[i + 1] - b.data[j + 1]) < 26 &&
		Math.abs(a.data[i + 2] - b.data[j + 2]) < 26;
	let changed = 0;
	for (let y = 0; y < height; y++)
		for (let x = 0; x < width; x++) {
			const i = 4 * (y * width + x);
			let same = like(i, i);
			for (let dy = -1; dy <= 1 && !same; dy++)
				for (let dx = -1; dx <= 1 && !same; dx++) {
					const nx = x + dx,
						ny = y + dy;
					if (nx >= 0 && ny >= 0 && nx < width && ny < height)
						same = like(i, 4 * (ny * width + nx));
				}
			if (!same) changed++;
			// The new page, pale, with what changed in red.
			for (let c = 0; c < 3; c++)
				out.data[i + c] = same ? 160 + Math.round(b.data[i + c] * 0.37) : [214, 20, 48][c];
			out.data[i + 3] = 255;
		}
	return { share: changed / (width * height), picture: PNG.sync.write(out) };
}

/** Below this a difference is noise: a caret, a loading bar. */
export const NOTICEABLE = 0.002;

/** A page's picture, named after its address and size. */
export const pictureName = (route: string, size: readonly number[]) =>
	route.replace(/[^\w.-]+/g, '_') + '-' + size.join('x') + '.png';
