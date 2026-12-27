import type { Item } from '@mybicocca/lab-server/protocol';

export interface Point {
	x: number;
	y: number;
}

/** x0, y0, x1, y1. */
export type Box = [number, number, number, number];

/** One floor's place on the drawing. */
export interface Strip {
	floor: string;
	level: number;
	/** Of everything drawn on it; outside stairs reach beyond the floor's own bounds. */
	bounds: Box;
	/** Where its upper edge is on the drawing, metres down. */
	top: number;
}

const GAP_M = 5;

/**
 * Lays the floors out one above the other, the highest on top, with the same x under the same x: a
 * staircase stands right above itself. On the drawing y grows downwards, on the plans upwards.
 */
export function stack(
	floors: Iterable<Item<'floor'>>,
	drawn: ReadonlyMap<string, Box> = new Map()
): Strip[] {
	let top = 0;
	return [...floors]
		.sort((a, b) => b.fields.level - a.fields.level)
		.map(({ id, fields }) => {
			const [x0, y0, x1, y1] = fields.bounds;
			const box = drawn.get(id) ?? fields.bounds;
			const bounds: Box = [
				Math.min(x0, box[0]),
				Math.min(y0, box[1]),
				Math.max(x1, box[2]),
				Math.max(y1, box[3])
			];
			const strip = { floor: id, level: fields.level, bounds, top };
			top += height(strip) + GAP_M;
			return strip;
		});
}

export const height = (s: Pick<Strip, 'bounds'>) => s.bounds[3] - s.bounds[1];

export const toDrawing = (s: Strip, p: Point): Point => ({ x: p.x, y: s.top + s.bounds[3] - p.y });
export const toPlan = (s: Strip, p: Point): Point => ({ x: p.x, y: s.bounds[3] - (p.y - s.top) });

/** The floor a spot on the drawing belongs to: the one it is on, or the nearest one. */
export function stripAt(strips: readonly Strip[], y: number): Strip | undefined {
	let best: Strip | undefined;
	let distance = Infinity;
	for (const s of strips) {
		const d = Math.max(s.top - y, y - (s.top + height(s)), 0);
		if (d < distance) [best, distance] = [s, d];
	}
	return best;
}

/** The part of the drawing the floors take up. */
export function extent(strips: readonly Strip[]): Box {
	const last = strips.at(-1);
	if (!last) return [0, 0, 100, 50];
	return [
		Math.min(...strips.map((s) => s.bounds[0])),
		strips[0].top,
		Math.max(...strips.map((s) => s.bounds[2])),
		last.top + height(last)
	];
}

/** What part of the drawing is on screen: pixels per metre, and the drawing's origin in pixels. */
export interface Camera {
	scale: number;
	x: number;
	y: number;
}

export const MIN_SCALE = 1;
export const MAX_SCALE = 400;

export const toScreen = (c: Camera, p: Point): Point => ({
	x: p.x * c.scale + c.x,
	y: p.y * c.scale + c.y
});
export const fromScreen = (c: Camera, p: Point): Point => ({
	x: (p.x - c.x) / c.scale,
	y: (p.y - c.y) / c.scale
});

/** Zooms so that what is under `at` stays under it. */
export function zoomed(c: Camera, at: Point, factor: number): Camera {
	const scale = Math.min(Math.max(c.scale * factor, MIN_SCALE), MAX_SCALE);
	const k = scale / c.scale;
	return { scale, x: at.x - (at.x - c.x) * k, y: at.y - (at.y - c.y) * k };
}

export interface View {
	width: number;
	height: number;
}

/** The outer pixels of a view that something else lies over. */
export interface Margin {
	left: number;
	right: number;
	top: number;
	bottom: number;
}

/** Shows a box of the drawing centred in the view. */
export function framing([x0, y0, x1, y1]: Readonly<Box>, view: View, margin: Margin): Camera {
	const w = Math.max(view.width - margin.left - margin.right, 50);
	const h = Math.max(view.height - margin.top - margin.bottom, 50);
	const scale = Math.min(
		Math.max(Math.min(w / Math.max(x1 - x0, 0.1), h / Math.max(y1 - y0, 0.1)), MIN_SCALE),
		MAX_SCALE
	);
	return {
		scale,
		x: margin.left + w / 2 - ((x0 + x1) / 2) * scale,
		y: margin.top + h / 2 - ((y0 + y1) / 2) * scale
	};
}

/** How much of the building stays in view around whatever is brought there, in metres across. */
const AROUND_M = 30;
/** Pixels between an item and the edge from which it counts as in view. */
const ROOM = 28;

const within = (p: Point, view: View, margin: Margin, room = ROOM) =>
	p.x >= margin.left + room &&
	p.x <= view.width - margin.right - room &&
	p.y >= margin.top + room &&
	p.y <= view.height - margin.bottom - room;

/** Whether a spot on the drawing lies in the free part of the view. */
export const inView = (c: Camera, spot: Point, view: View, margin: Margin) =>
	within(toScreen(c, spot), view, margin);

/**
 * How to look at a box of the drawing without losing what is around it. Null if it can be seen well
 * already; `readable` says whether things have a good size as it is.
 */
export function reveal(
	now: Camera,
	[x0, y0, x1, y1]: Readonly<Box>,
	view: View,
	margin: Margin,
	readable: boolean
): Camera | null {
	const free = Math.max(view.width - margin.left - margin.right, 50);
	const closest = free / AROUND_M;
	const good = readable || now.scale >= closest * 0.99;
	const corners = [
		{ x: x0, y: y0 },
		{ x: x1, y: y1 }
	];
	if (good && corners.every((p) => inView(now, p, view, margin))) return null;
	const middle = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
	const at = (scale: number): Camera => {
		const [cx, cy] = [
			(margin.left + view.width - margin.right) / 2,
			(margin.top + view.height - margin.bottom) / 2
		];
		return { scale, x: cx - middle.x * scale, y: cy - middle.y * scale };
	};
	const moved = at(now.scale);
	if (good && now.scale <= closest * 1.01 && corners.every((p) => inView(moved, p, view, margin)))
		return moved;
	const around = 6;
	const whole = framing([x0 - around, y0 - around, x1 + around, y1 + around], view, margin);
	return whole.scale > closest ? at(closest) : whole;
}

/** Moves the view just enough to bring a spot back into its free part. */
export function keptInView(c: Camera, spot: Point, view: View, margin: Margin): Camera {
	const p = toScreen(c, spot);
	const clamp = (v: number, low: number, high: number) =>
		low > high ? (low + high) / 2 : Math.min(Math.max(v, low), high);
	const x = clamp(p.x, margin.left + ROOM, view.width - margin.right - ROOM);
	const y = clamp(p.y, margin.top + ROOM, view.height - margin.bottom - ROOM);
	return { ...c, x: c.x + x - p.x, y: c.y + y - p.y };
}
