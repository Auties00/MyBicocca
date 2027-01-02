// The search for the three marker pixels (MARKERS in src/page/contract.ts) in a screenshot.
//
// The three markers sit in one column, top to bottom, the middle one halfway between the others
// (src/page's `paint`). Each is drawn at the page's device pixel ratio, so in the screenshot it is a
// small blob of pixels rather than one: blobs are found per colour, and a set is a magenta blob above
// a green one above a blue one, in one column, evenly spaced, of about the same size. The tap goes to
// the middle (green) blob. A set whose top or bottom blob is smaller than the others is partly under
// something (a bar, the keyboard, another layer) and does not count.
import { LINE, MARKERS } from '../../page/contract.ts';
import type { Point } from '../device.ts';
import type { Picture } from './picture.ts';

/** What a search for the markers found. The reasons feed the step's error message. */
export type Markers =
	| { kind: 'found'; at: Point }
	| { kind: 'missing'; screen: { width: number; height: number } }
	/** Some colours seen, not all three in a column: something covers part of the control. */
	| { kind: 'covered'; seen: number }
	/** More than one set: the screenshot holds two copies of the control. */
	| { kind: 'ambiguous'; count: number };

/** What one screenshot shows: the marks, and whether it is of the page as it is now. */
export interface Seen {
	markers: Markers;
	current: boolean;
}

/** Why a search found no control to press, for the step's error message. */
export function explainMarkers(markers: Markers): string {
	if (markers.kind === 'missing')
		return `no marker on the ${markers.screen.width}×${markers.screen.height} screen: something hides the control (the keyboard, a bar, another window)`;
	if (markers.kind === 'covered') return `partly covered: ${markers.seen} of the 3 marker colours seen, not a whole set in one column`;
	if (markers.kind === 'ambiguous') return `ambiguous: ${markers.count} copies of the control on screen`;
	return 'found';
}

/**
 * How far each channel may be from a marker's colour. Screens draw the markers exactly, but the
 * blob's edge blends with what is around it at a fractional pixel ratio; the core stays within this.
 */
const TOLERANCE = 20;
/**
 * How bright a marker must still be. Firefox for iOS with its toolbar at the top throws its shadow over the
 * page's first points: white shows as 223 of 255 at the toolbar, 234 ten points under it, 250 at 26 (iOS
 * 26.5, another Mac, 29 Dec 2026). The upper mark of the search button there was half lost, and the button
 * taken for partly covered. Darker than this, something lies over it.
 */
const LEAST_BRIGHT = 217;
/** The top and bottom blobs must each have at least this share of the largest blob's pixels. */
const WHOLE = 0.6;

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const COLOURS = MARKERS.map(channels);
const LINE_COLOUR = channels(LINE);
/** How many pixels of the line `paint` draws must show one under the other: no icon's edge is taken for it. */
const LINE_LEAST = 24;

interface Blob {
	colour: number;
	x: number;
	y: number;
	count: number;
	width: number;
	height: number;
}

interface Box {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

/**
 * Searches a screenshot for the markers. `near` narrows the search to a box around the predicted
 * point first, then the whole screen. Only the box searched is classified.
 */
export function findMarkers(image: Picture, near?: { at: Point; radius: number }): Markers {
	if (near) {
		const box = around(near, image);
		if (box) {
			const local = judge(blobs(image, box), image);
			// The prediction tells two copies apart: one whole set where the control should be wins.
			if (local.kind === 'found') return local;
		}
	}
	return judge(blobs(image, { left: 0, top: 0, right: image.width, bottom: image.height }), image);
}

/**
 * The same search, and whether the screenshot shows the page the marks were drawn in: any mark says
 * so, and where none shows, the line `paint` draws in the same frame (`caughtUp`).
 */
export function look(image: Picture, near?: { at: Point; radius: number }): Seen {
	const markers = findMarkers(image, near);
	return { markers, current: markers.kind !== 'missing' || caughtUp(image) };
}

/** Whether the line `paint` draws with the marks shows anywhere: enough of its pixels one under the other. */
function caughtUp({ data, width, height }: Picture): boolean {
	for (let x = 0; x < width; x++)
		for (let y = 0, run = 0; y < height; y++) {
			const i = 4 * (y * width + x);
			run = like(data, i, litAt(data, i), LINE_COLOUR) ? run + 1 : 0;
			if (run === LINE_LEAST) return true;
		}
	return false;
}

/** Where each marker colour shows in a screenshot, the larger blobs first: colour, middle, pixels. */
export function markerBlobs(image: Picture): { colour: number; x: number; y: number; count: number }[] {
	return blobs(image, { left: 0, top: 0, right: image.width, bottom: image.height })
		.sort((a, b) => b.count - a.count)
		.map(({ colour, x, y, count }) => ({ colour, x, y, count }));
}

/**
 * Whether no marker pixel is left in the screenshot: anywhere, or with `near`, in the box around the
 * place the set was found (the rest of the screen may hold a copy of the control, or the app's own
 * colours, which say nothing about this control's markers).
 */
export function markersGone(image: Picture, near?: { at: Point; radius: number }): boolean {
	const box = near ? around(near, image) : { left: 0, top: 0, right: image.width, bottom: image.height };
	return !box || clean(image, box);
}

/** Whether no pixel in the box has a mark's colour. */
function clean({ data, width }: Picture, box: Box): boolean {
	for (let y = box.top; y < box.bottom; y++)
		for (let x = box.left; x < box.right; x++) if (colourAt(data, 4 * (y * width + x)) >= 0) return false;
	return true;
}

/**
 * The least a mark left on a phone's screen is wide, high and filled: drawn it is some 30 by 18 of its pixels,
 * all of its colour (page `paint`). The rim of Safari's glass is a line of 1 to 3 pixels.
 */
const LEFT = { side: 5, filled: 0.6 };

/**
 * Whether a mark is still on the screen after its control was pressed: any pixel of a mark's colour where the
 * set was (`near`), or a whole mark anywhere, as the page may have scrolled since. Not any such pixel anywhere:
 * the address pill of Safari 26.5 lies over a crimson button once the keys are up, and the rim of its glass is
 * drawn in magenta there (240, 20, 150), at moments within a mark's colour. "Marker pixels are still on the
 * screen" came of it at every phone number typed (three jobs of CI run 52878852159).
 */
export function marksStayed(image: Picture, near: { at: Point; radius: number }): boolean {
	const box = around(near, image);
	if (box && !clean(image, box)) return true;
	return blobs(image, { left: 0, top: 0, right: image.width, bottom: image.height }).some(
		(b) => Math.min(b.width, b.height) >= LEFT.side && b.count >= LEFT.filled * b.width * b.height
	);
}

/** The box `radius` pixels around a point, cut to the image; null when nothing of it is on screen. */
function around(near: { at: Point; radius: number }, image: { width: number; height: number }): Box | null {
	const r = Math.max(1, Math.round(near.radius));
	const box = {
		left: clamp(Math.round(near.at.x) - r, 0, image.width),
		top: clamp(Math.round(near.at.y) - r, 0, image.height),
		right: clamp(Math.round(near.at.x) + r + 1, 0, image.width),
		bottom: clamp(Math.round(near.at.y) + r + 1, 0, image.height)
	};
	return box.right > box.left && box.bottom > box.top ? box : null;
}

export function clamp(value: number, low: number, high: number) {
	return Math.min(high, Math.max(low, value));
}

/**
 * The marker colour (0, 1, 2) of the pixel at byte offset `i`, or -1. Each colour has no red or no green: a pixel with
 * more of both than the tolerance, as nearly all of a page's, is none of them, whatever shade lies over it.
 */
function colourAt(data: Buffer, i: number): number {
	if (data[i] > TOLERANCE && data[i + 1] > TOLERANCE) return -1;
	const lit = litAt(data, i);
	if (lit) for (let c = 0; c < COLOURS.length; c++) if (like(data, i, lit, COLOURS[c])) return c;
	return -1;
}

/**
 * What the shade over the pixel at byte offset `i` is made up with; 0 for one too dark, or transparent. Each
 * colour looked for has a channel at 255: what the brightest is short of it is shade, over all three alike.
 */
function litAt(data: Buffer, i: number): number {
	const bright = Math.max(data[i], data[i + 1], data[i + 2]);
	return data[i + 3] < 128 || bright < LEAST_BRIGHT ? 0 : 255 / bright;
}

function like(data: Buffer, i: number, lit: number, [r, g, b]: number[]): boolean {
	return (
		Math.abs(data[i] * lit - r) <= TOLERANCE && Math.abs(data[i + 1] * lit - g) <= TOLERANCE && Math.abs(data[i + 2] * lit - b) <= TOLERANCE
	);
}

/** Connected blobs (8 neighbours) of each marker colour inside the box; only the box is classified. */
function blobs(image: Picture, box: Box): Blob[] {
	const w = box.right - box.left,
		h = box.bottom - box.top;
	// One byte per pixel of the box: 0 for none, 1 + the marker colour otherwise.
	const mask = new Uint8Array(w * h);
	for (let y = 0; y < h; y++)
		for (let x = 0; x < w; x++) mask[y * w + x] = colourAt(image.data, 4 * ((y + box.top) * image.width + x + box.left)) + 1;
	const found: Blob[] = [];
	const stack: number[] = [];
	for (let start = 0; start < mask.length; start++) {
		const colour = mask[start];
		if (!colour) continue;
		mask[start] = 0;
		stack.push(start);
		let count = 0,
			sx = 0,
			sy = 0,
			left = w,
			right = -1,
			top = h,
			bottom = -1;
		while (stack.length) {
			const p = stack.pop()!;
			const px = p % w,
				py = (p - px) / w;
			count++;
			sx += px;
			sy += py;
			if (px < left) left = px;
			if (px > right) right = px;
			if (py < top) top = py;
			if (py > bottom) bottom = py;
			for (let dy = -1; dy <= 1; dy++)
				for (let dx = -1; dx <= 1; dx++) {
					const nx = px + dx,
						ny = py + dy;
					if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
					const q = ny * w + nx;
					if (mask[q] === colour) {
						mask[q] = 0;
						stack.push(q);
					}
				}
		}
		found.push({
			colour: colour - 1,
			x: box.left + sx / count,
			y: box.top + sy / count,
			count,
			width: right - left + 1,
			height: bottom - top + 1
		});
	}
	return found;
}

/** Whole sets among the blobs, and what that means for the tap. */
function judge(found: Blob[], image: Picture): Markers {
	if (!found.length) return { kind: 'missing', screen: { width: image.width, height: image.height } };
	const [tops, middles, bottoms] = [0, 1, 2].map((c) => found.filter((b) => b.colour === c));
	const sets: Blob[] = [];
	for (const middle of middles) {
		let best: { top: Blob; bottom: Blob; error: number } | undefined;
		for (const top of tops) {
			if (top.y >= middle.y || !column(top, middle)) continue;
			for (const bottom of bottoms) {
				if (bottom.y <= middle.y || !column(bottom, middle)) continue;
				const span = bottom.y - top.y;
				const error = Math.abs((top.y + bottom.y) / 2 - middle.y);
				// Evenly spaced: the middle within a sixth of the span (and a few pixels) of halfway.
				if (error > Math.max(3, span / 6)) continue;
				if (!best || error < best.error) best = { top, bottom, error };
			}
		}
		if (!best) continue;
		const largest = Math.max(best.top.count, middle.count, best.bottom.count);
		if ([best.top, middle, best.bottom].every((b) => b.count >= WHOLE * largest)) sets.push(middle);
	}
	if (sets.length === 1) return { kind: 'found', at: { x: Math.round(sets[0].x), y: Math.round(sets[0].y) } };
	if (sets.length > 1) return { kind: 'ambiguous', count: sets.length };
	return { kind: 'covered', seen: new Set(found.map((b) => b.colour)).size };
}

/** Whether two blobs are in one column: their middles closer than either is wide, and a few pixels. */
function column(a: Blob, b: Blob) {
	return Math.abs(a.x - b.x) <= Math.max(3, Math.max(a.width, b.width) * 0.6);
}
