// Pixel work on screenshots that is not the marker search: cutting out the page's viewport, and
// telling whether the screen draws anything. Run in the marker worker (markers.ts), off the main
// thread, since decoding a full screenshot takes a few hundred milliseconds.
import { PNG } from 'pngjs';
import type { Bounds } from './ui.ts';

/** A part of a PNG, as PNG. */
export function crop(png: Buffer, box: Bounds): Buffer {
	const image = PNG.sync.read(png);
	const left = Math.max(0, box.left),
		top = Math.max(0, box.top);
	const width = Math.min(image.width, box.right) - left,
		height = Math.min(image.height, box.bottom) - top;
	if (width <= 0 || height <= 0) throw Error('Nothing to crop');
	const out = new PNG({ width, height });
	PNG.bitblt(image, out, left, top, width, height, 0, 0);
	return PNG.sync.write(out);
}

/** Whether the screen shows anything: after a crash the emulator's graphics can stay black. */
export function drawing(png: Buffer): boolean {
	const image = PNG.sync.read(png);
	let lit = 0,
		seen = 0;
	for (let i = 0; i < image.data.length; i += 4 * 97, seen++) if (image.data[i] + image.data[i + 1] + image.data[i + 2] > 24) lit++;
	return lit > seen * 0.01;
}
