// Whether a page is restored after turning the device and back: two viewport screenshots compared
// with pixelmatch. For the suite's turning scenarios; anti-aliased pixels do not count, since text is
// never drawn twice in exactly the same way. With `redrawn`, nor do edges drawn again a pixel aside:
// a pixel counts only if neither picture has a pixel of nearly its colour within one pixel around it
// in the other (iOS 15 redraws the edges of a dialog's fields, buttons and icons so after a turn, its
// parts in place to the hundredth of a pixel: 0.48% of the picture, CI run 51497325102).
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import type { Viewport } from '../page/contract.ts';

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

/**
 * How wide a picture of the page is, in CSS pixels as the screen shows them: the visual viewport, and beside it
 * the scroll bar that takes room of its own in a desktop's window. Windows Server 2022's Firefox pictured a page of
 * 373 pixels and its bar of 17 (CI run 51976516744); Windows 11 lays the bar over the page. Less than two pixels are
 * `innerWidth`'s rounding, not a bar.
 */
export function pictured({ innerWidth, visual }: Pick<Viewport, 'innerWidth' | 'visual'>, desktop: boolean): number {
	const shown = visual.width * visual.scale;
	return desktop && visual.scale === 1 && innerWidth - shown >= 2 ? innerWidth : shown;
}

/**
 * How wide a picture of what the screen shows may be, in its pixels, for a page `shown` CSS pixels wide at
 * `ratio` pixels each, and how many of its pixels one CSS pixel is. The browser's own picture may cover
 * whole CSS pixels: 1442 of the screen's for the 426.67 of a 1440-pixel screen at 3.375 (Android 37's
 * WebView, CI run 51976516744). Its scale is the page's all the same.
 */
export function asWide(picture: Buffer, shown: number, ratio: number): { fits: boolean; scale: number } {
	const width = picture.readUInt32BE(16);
	const wide = Math.round(shown * ratio);
	const whole = Math.ceil(Math.ceil(shown) * ratio);
	return { fits: width >= wide - 1 && width <= Math.max(wide + 1, whole), scale: width > wide + 1 ? ratio : width / shown };
}

/** A box in a picture, in its pixels, and how much of each corner is round: what stands behind shows there. */
export interface Part {
	left: number;
	top: number;
	width: number;
	height: number;
	corner: number;
}

/** Whether the pixel (x, y) lies in `part` and in none of its corners. */
function inside({ left, top, width, height, corner }: Part, x: number, y: number) {
	const [right, below] = [left + width - 1 - x, top + height - 1 - y];
	const [across, down] = [Math.min(x - left, right), Math.min(y - top, below)];
	return across >= 0 && down >= 0 && (across >= corner || down >= corner);
}

/** Moves what `picture` shows back by `shift`, in its pixels; what comes in at an edge is white. */
function back(picture: PNG, { x, y }: { x: number; y: number }) {
	const { width, height } = picture;
	const data = Buffer.alloc(picture.data.length, 255);
	const [from, to] = [Math.max(0, -x), Math.min(width, width - x)];
	for (let row = Math.max(0, -y); row < Math.min(height, height - y); row++)
		picture.data.copy(data, 4 * (row * width + from), 4 * ((row + y) * width + from + x), 4 * ((row + y) * width + to + x));
	picture.data = data;
}

export function restored(
	before: Buffer,
	after: Buffer,
	options: { threshold?: number; noticeable?: number; redrawn?: boolean; within?: Part; shift?: { x: number; y: number }; anyHeight?: boolean } = {}
): Restored {
	const a = PNG.sync.read(before);
	const b = PNG.sync.read(after);
	const height = Math.min(a.height, b.height);
	const whole = !options.within || options.within.top + options.within.height <= height;
	if (a.width !== b.width || (a.height !== b.height && !(options.anyHeight && whole))) return { same: false, share: 1, otherSize: true };
	if (options.shift) back(b, options.shift);
	for (const picture of [a, b]) {
		picture.data = picture.data.subarray(0, 4 * height * picture.width);
		picture.height = height;
	}
	const threshold = options.threshold ?? 0.1;
	let size = a.width * a.height;
	if (options.within) {
		// What lies outside counts as it was, and the share is one of the part.
		size = 0;
		for (let y = 0; y < a.height; y++)
			for (let x = 0; x < a.width; x++) {
				const i = 4 * (y * a.width + x);
				if (inside(options.within, x, y)) size++;
				else a.data.copy(b.data, i, i, i + 4);
			}
		if (!size) throw Error(`Nothing of the part to compare is in the picture: ${JSON.stringify(options.within)}`);
	}
	const out = new PNG({ width: a.width, height: a.height });
	let changed = pixelmatch(a.data, b.data, out.data, a.width, a.height, { threshold, includeAA: false, diffColor: DIFF, alpha: 0.3 });
	if (options.redrawn) {
		// The pixels pixelmatch painted in DIFF: those drawn again a pixel aside go back to the page's
		// own colour, pale as the rest, and are not counted.
		const most = MAX_DELTA * threshold * threshold;
		for (let y = 0; y < a.height; y++)
			for (let x = 0; x < a.width; x++) {
				const i = 4 * (y * a.width + x);
				if (out.data[i] !== DIFF[0] || out.data[i + 1] !== DIFF[1] || out.data[i + 2] !== DIFF[2]) continue;
				if (!nearby(a, i, b, x, y, most) || !nearby(b, i, a, x, y, most)) continue;
				const grey = 255 + ((0.299 * b.data[i] + 0.587 * b.data[i + 1] + 0.114 * b.data[i + 2] - 255) * 0.3);
				out.data.fill(Math.round(grey), i, i + 3);
				changed--;
			}
	}
	const share = changed / (size || 1);
	return { same: share < (options.noticeable ?? NOTICEABLE), share, otherSize: false, picture: PNG.sync.write(out) };
}

/**
 * `restored`, for a part whose place on the screen is known to a pixel only: also compared one pixel higher and
 * lower than `shift`, and the best of the three counts. The page's start is found by its marks each time, and a dialog
 * 14.5 pixels up was compared 13 up, 0.92% of it; 14 or 15 up it is the same (27.0-phone-2, CI run 53017330283).
 */
export function restoredNear(before: Buffer, after: Buffer, shift: { x: number; y: number }, options: Omit<Parameters<typeof restored>[2] & object, 'shift'>): Restored {
	let best = restored(before, after, { ...options, shift });
	for (const by of [-1, 1]) {
		if (best.same) break;
		const next = restored(before, after, { ...options, shift: { x: shift.x, y: shift.y + by } });
		if (next.share < best.share) best = next;
	}
	return best;
}

/** The share of pixels one move of a part may leave unexplained: what it uncovers at its rounded edge. */
const UNCOVERED = 0.0005;

/**
 * The one move, along one axis and of `most` of the picture's pixels at most, that makes `after` out of
 * `before`, or undefined. Every pixel that changed must show what stood the move away before, and what it
 * showed must stand the move away now: a part that went, came or changed is no move, nor are two moves.
 */
export function movedAside(before: Buffer, after: Buffer, most: number): { dx: number; dy: number } | undefined {
	const a = PNG.sync.read(before);
	const b = PNG.sync.read(after);
	if (a.width !== b.width || a.height !== b.height) return undefined;
	const other = (from: PNG, i: number, to: PNG, x: number, y: number) =>
		x < 0 || y < 0 || x >= to.width || y >= to.height || delta(from.data, i, to.data, 4 * (y * to.width + x)) > MAX_DELTA * 0.01;
	const changed: [number, number][] = [];
	for (let y = 0; y < a.height; y++)
		for (let x = 0; x < a.width; x++) if (other(a, 4 * (y * a.width + x), b, x, y)) changed.push([x, y]);
	const allowed = UNCOVERED * a.width * a.height;
	for (let by = 1; by <= most; by++)
		for (const [dx, dy] of [
			[0, -by],
			[0, by],
			[-by, 0],
			[by, 0]
		]) {
			const left = changed.filter(([x, y]) => {
				const i = 4 * (y * a.width + x);
				return other(b, i, a, x - dx, y - dy) || other(a, i, b, x + dx, y + dy);
			});
			if (left.length < allowed) return { dx, dy };
		}
	return undefined;
}

/** A box in the picture's pixels, with round corners. */
export interface Over {
	left: number;
	top: number;
	right: number;
	bottom: number;
	radius: number;
}

/**
 * Whether `after` is `before` with nothing but the page behind `over` drawn one screen pixel higher or
 * lower: the one move, and which way, or undefined. For two pictures `restored` found to differ. No pixel within any of `over` may have changed; its
 * outermost pixel, where the page shines through a round edge, and what lies outside its corners do not
 * count as within.
 */
export function movedBehind(before: Buffer, after: Buffer, over: readonly Over[]): 1 | -1 | undefined {
	const move = movedAside(before, after, 1);
	if (!move?.dy || !over.length) return undefined;
	const a = PNG.sync.read(before);
	const b = PNG.sync.read(after);
	for (const box of over) {
		const [left, top, right, bottom, radius] = [box.left + 1, box.top + 1, box.right - 1, box.bottom - 1, Math.max(0, box.radius - 1)];
		for (let y = Math.max(0, Math.ceil(top)); y <= Math.min(a.height, bottom) - 1; y++)
			for (let x = Math.max(0, Math.ceil(left)); x <= Math.min(a.width, right) - 1; x++) {
				const [mx, my] = [x + 0.5, y + 0.5];
				const cx = Math.min(Math.max(mx, left + radius), right - radius);
				const cy = Math.min(Math.max(my, top + radius), bottom - radius);
				if (Math.hypot(mx - cx, my - cy) > radius && (mx !== cx || my !== cy)) continue;
				const i = 4 * (y * a.width + x);
				if (delta(a.data, i, b.data, i) > MAX_DELTA * 0.01) return undefined;
			}
	}
	return move.dy > 0 ? 1 : -1;
}

const DIFF: [number, number, number] = [214, 20, 48];
/** pixelmatch's largest colour difference (YIQ): its threshold is a share of it, squared. */
const MAX_DELTA = 35215;

/** Whether the pixel at byte `i` of `from` has one of nearly its colour within one pixel around (x, y) in `to`. */
function nearby(from: PNG, i: number, to: PNG, x: number, y: number, most: number) {
	for (let dy = -1; dy <= 1; dy++)
		for (let dx = -1; dx <= 1; dx++) {
			const nx = x + dx,
				ny = y + dy;
			if (nx < 0 || ny < 0 || nx >= to.width || ny >= to.height) continue;
			if (delta(from.data, i, to.data, 4 * (ny * to.width + nx)) <= most) return true;
		}
	return false;
}

/** pixelmatch's colour difference (YIQ, squared), blending each pixel on white by its alpha. */
function delta(a: Buffer, i: number, b: Buffer, j: number) {
	const blend = (c: number, alpha: number) => 255 + (c - 255) * alpha;
	const [r1, g1, b1] = [0, 1, 2].map((k) => blend(a[i + k], a[i + 3] / 255));
	const [r2, g2, b2] = [0, 1, 2].map((k) => blend(b[j + k], b[j + 3] / 255));
	const y = (r: number, g: number, bl: number) => r * 0.29889531 + g * 0.58662247 + bl * 0.11448223;
	const iq = (r: number, g: number, bl: number) => [r * 0.59597799 - g * 0.2741761 - bl * 0.32180189, r * 0.21147017 - g * 0.52261711 + bl * 0.31114694];
	const dy = y(r1, g1, b1) - y(r2, g2, b2);
	const [i1, q1] = iq(r1, g1, b1);
	const [i2, q2] = iq(r2, g2, b2);
	return 0.5053 * dy * dy + 0.299 * (i1 - i2) ** 2 + 0.1957 * (q1 - q2) ** 2;
}
