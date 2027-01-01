// Pictures: PNGs decoded, turned, cut, scaled and encoded by sharp, in its own threads, since this process also serves
// the site. Colours stay as the file has them: no colour profile is applied, as the marks are searched by their colour.
import sharp, { type Sharp } from 'sharp';

/** A picture's pixels: red, green, blue and alpha, a byte each, row by row from the top. */
export interface Picture {
	readonly width: number;
	readonly height: number;
	readonly data: Buffer;
}

interface Box {
	x: number;
	y: number;
	width: number;
	height: number;
}

async function pixels(from: Sharp): Promise<Picture> {
	const { data, info } = await from.toColourspace('srgb').ensureAlpha().raw({ depth: 'uchar' }).toBuffer({ resolveWithObject: true });
	return { width: info.width, height: info.height, data };
}

/** Takes no profile of the file into account (`ignoreIcc`). */
const read = (png: Buffer) => sharp(png, { ignoreIcc: true });
const of = ({ width, height, data }: Picture) => sharp(data, { raw: { width, height, channels: 4 } });

export const decode = (png: Buffer): Promise<Picture> => pixels(read(png));

/** Decoded, and turned a quarter counter-clockwise. */
export const decodeTurned = (png: Buffer): Promise<Picture> => pixels(read(png).rotate(270));

export const encode = (picture: Picture): Promise<Buffer> => of(picture).png().toBuffer();

/** The size a PNG says it has, without decoding it. */
export function pngSize(png: Buffer) {
	if (png.length < 24 || png.readUInt32BE(12) !== 0x49484452) throw Error('Not a PNG');
	return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

/** The box cut out, as a PNG, and scaled (linear) to `size` when given. */
export async function cut(picture: Picture, box: Box, size?: { width: number; height: number }): Promise<Buffer> {
	const left = Math.max(0, Math.round(box.x));
	const top = Math.max(0, Math.round(box.y));
	const width = Math.min(picture.width - left, Math.round(box.width));
	const height = Math.min(picture.height - top, Math.round(box.height));
	if (width <= 0 || height <= 0) throw Error('Nothing to crop');
	const part = of(picture).extract({ left, top, width, height });
	return (size ? part.resize({ ...size, fit: 'fill', kernel: 'linear' }) : part).png().toBuffer();
}
