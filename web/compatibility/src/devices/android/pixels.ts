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

/** Whether `colour` (#rrggbb) fills the page: three tenths of the screen, of which bars may take the rest, or `least` of a part. */
export function filled(png: Buffer, colour: string, least = 0.3): boolean {
	const image = PNG.sync.read(png);
	const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(colour.slice(at, at + 2), 16));
	let same = 0,
		seen = 0;
	for (let i = 0; i < image.data.length; i += 4 * 97, seen++)
		if (Math.abs(image.data[i] - r) < 24 && Math.abs(image.data[i + 1] - g) < 24 && Math.abs(image.data[i + 2] - b) < 24) same++;
	return same > seen * least;
}

/**
 * A screenshot in the panel's pixels, given in the pixels of the display drawn on it: Android fits a
 * display of another size (`wm size`) into the panel, centred, with black beside it. The nearest
 * pixel is taken, never a blend, so the markers keep their colours.
 */
export function unfit(png: Buffer, screen: { width: number; height: number }): Buffer {
	const panel = PNG.sync.read(png);
	if (panel.width === screen.width && panel.height === screen.height) return png;
	const scale = Math.min(panel.width / screen.width, panel.height / screen.height);
	const left = (panel.width - screen.width * scale) / 2;
	const top = (panel.height - screen.height * scale) / 2;
	const from = (at: number, start: number, end: number) => Math.min(end - 1, Math.floor(start + (at + 0.5) * scale));
	const columns = Array.from({ length: screen.width }, (_, x) => from(x, left, panel.width));
	const source = new Uint32Array(panel.data.buffer, panel.data.byteOffset, panel.width * panel.height);
	const out = new PNG({ width: screen.width, height: screen.height });
	const target = new Uint32Array(out.data.buffer, out.data.byteOffset, screen.width * screen.height);
	for (let y = 0; y < screen.height; y++) {
		const row = from(y, top, panel.height) * panel.width;
		for (let x = 0; x < screen.width; x++) target[y * screen.width + x] = source[row + columns[x]];
	}
	return PNG.sync.write(out, { deflateLevel: 1, filterType: 0 });
}
