export interface Size {
	width: number;
	height: number;
}

/** The square of a picture that is kept, in the picture's own pixels. */
export interface Crop {
	x: number;
	y: number;
	size: number;
}

/** How many times smaller than the picture the square can get. */
const CLOSEST = 10;

const clamp = (v: number, low: number, high: number) => Math.min(Math.max(v, low), high);
const largest = ({ width, height }: Size) => Math.min(width, height);

/** As much as fits in a square, from the middle. */
export function wholeOf(of: Size): Crop {
	const size = largest(of);
	return { x: (of.width - size) / 2, y: (of.height - size) / 2, size };
}

/** Moves the square over the picture, but never off it. */
export const moved = (crop: Crop, of: Size, dx: number, dy: number): Crop => ({
	size: crop.size,
	x: clamp(crop.x + dx, 0, of.width - crop.size),
	y: clamp(crop.y + dy, 0, of.height - crop.size)
});

/** Makes the square `times` smaller around a spot in it, given as a share of its sides. */
export function closer(crop: Crop, of: Size, times: number, at = { x: 0.5, y: 0.5 }): Crop {
	const size = clamp(crop.size / times, largest(of) / CLOSEST, largest(of));
	const less = crop.size - size;
	return moved({ x: crop.x + less * at.x, y: crop.y + less * at.y, size }, of, 0, 0);
}

/** From 0, everything, to 1, as close as it goes; each step looks like the same change. */
export const zoomOf = (crop: Crop, of: Size) =>
	Math.log(largest(of) / crop.size) / Math.log(CLOSEST);

export const atZoom = (crop: Crop, of: Size, zoom: number) =>
	closer(crop, of, crop.size / (largest(of) / CLOSEST ** zoom));

const SIDE = 256;
const MOST_BYTES = 200 * 1024;

/** The square as a small picture of its own, without anything else the file had in it. */
export async function cutOut(image: ImageBitmap, { x, y, size }: Crop): Promise<Blob> {
	const canvas = new OffscreenCanvas(SIDE, SIDE);
	const context = canvas.getContext('2d')!;
	context.fillStyle = '#fff';
	context.fillRect(0, 0, SIDE, SIDE);
	context.imageSmoothingQuality = 'high';
	context.drawImage(image, x, y, size, size, 0, 0, SIDE, SIDE);
	for (const [type, quality] of [
		['image/webp', 0.9],
		['image/jpeg', 0.9],
		['image/jpeg', 0.6]
	] as const) {
		const made = await canvas.convertToBlob({ type, quality });
		// A browser that can't write a type quietly makes a PNG.
		if (made.type === type && made.size <= MOST_BYTES) return made;
	}
	throw new Error("this browser can't make a small picture of it");
}
