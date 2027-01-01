export interface ImageKind {
	type: 'image/webp' | 'image/jpeg';
	width: number;
	height: number;
}

const letters = (bytes: Uint8Array, at: number, count: number) =>
	String.fromCharCode(...bytes.subarray(at, at + count));

/** What a file is and how big, by its own first bytes and not by what it is called; null if neither kind. */
export function imageIn(bytes: Uint8Array): ImageKind | null {
	const size = webpSize(bytes);
	if (size) return { type: 'image/webp', ...size };
	const jpeg = jpegSize(bytes);
	return jpeg && { type: 'image/jpeg', ...jpeg };
}

type Size = { width: number; height: number };

const sized = (width: number, height: number): Size | null =>
	width > 0 && height > 0 ? { width, height } : null;

/** A still one, and nothing after its end. */
function webpSize(bytes: Uint8Array): Size | null {
	if (bytes.length < 30 || letters(bytes, 0, 4) !== 'RIFF' || letters(bytes, 8, 4) !== 'WEBP')
		return null;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (view.getUint32(4, true) + 8 !== bytes.length) return null;
	switch (letters(bytes, 12, 4)) {
		case 'VP8 ':
			if (view.getUint16(23) !== 0x9d01 || bytes[25] !== 0x2a) return null;
			return sized(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff);
		case 'VP8L': {
			if (bytes[20] !== 0x2f) return null;
			const bits = view.getUint32(21, true);
			return sized((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1);
		}
		case 'VP8X': {
			const side = (at: number) => (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16)) + 1;
			const moves = (bytes[20] & 0b10) !== 0;
			return moves ? null : sized(side(24), side(27));
		}
		default:
			return null;
	}
}

/** From the first part that says how a frame is packed. */
function jpegSize(bytes: Uint8Array): Size | null {
	if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	for (let at = 2; at + 9 < bytes.length && bytes[at] === 0xff;) {
		const kind = bytes[at + 1];
		// C4, C8 and CC are in the same range, but are tables and an extension.
		if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind))
			return sized(view.getUint16(at + 7), view.getUint16(at + 5));
		at += 2 + view.getUint16(at + 2);
	}
	return null;
}
