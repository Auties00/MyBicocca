import { imageAt } from '@mybicocca/lab-server/html';
import { MAX_IMAGE_BYTES, MAX_IMAGE_PX } from '@mybicocca/lab-server/protocol';

/** The images that the text may hold while it is written: those the server keeps, and the demo's. */
export const inEditor = (src: string) => (imageAt(src) || src.startsWith('blob:') ? src : null);

/** Tells the styles how wide each image is, because one is never drawn larger than it is. */
export const sized = (html: string) =>
	html.replaceAll(/(<img [^>]*) width="(\d+)"/g, '$1 style="--width: $2" width="$2"');

/** How big a picture is drawn so that neither side is longer than allowed. */
export function fitted(width: number, height: number): [number, number] {
	const scale = Math.min(MAX_IMAGE_PX / Math.max(width, height), 1);
	return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
}

/** Small enough to send, and without what the camera wrote inside, like the place. */
export async function shrink(file: Blob): Promise<Blob> {
	const image = await createImageBitmap(file);
	const canvas = new OffscreenCanvas(...fitted(image.width, image.height));
	const context = canvas.getContext('2d')!;
	context.imageSmoothingQuality = 'high';
	const draw = () => context.drawImage(image, 0, 0, canvas.width, canvas.height);
	draw();
	for (const [type, quality] of [
		['image/webp', 0.85],
		['image/webp', 0.6],
		['image/jpeg', 0.85],
		['image/jpeg', 0.6]
	] as const) {
		if (type === 'image/jpeg') {
			// It has no see-through parts, and would make them black.
			context.fillStyle = '#fff';
			context.fillRect(0, 0, canvas.width, canvas.height);
			draw();
		}
		const made = await canvas.convertToBlob({ type, quality });
		// A browser that can't write a type quietly makes a PNG.
		if (made.type === type && made.size <= MAX_IMAGE_BYTES) return made;
	}
	throw new Error("this browser can't make it small enough");
}
