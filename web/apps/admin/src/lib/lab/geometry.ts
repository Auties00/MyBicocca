import type { Item } from '@mybicocca/lab-server/protocol';
import type { Box, Point } from './stack.ts';

/** The nearest spot to `p` on the segment from `a` to `b`. */
export function onSegment(p: Point, a: Point, b: Point): Point {
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const length2 = dx * dx + dy * dy;
	const t = length2 && Math.min(Math.max(((p.x - a.x) * dx + (p.y - a.y) * dy) / length2, 0), 1);
	return { x: a.x + t * dx, y: a.y + t * dy };
}

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export function pointsOf(flat: readonly number[]): Point[] {
	const out: Point[] = [];
	for (let i = 0; i + 1 < flat.length; i += 2) out.push({ x: flat[i], y: flat[i + 1] });
	return out;
}

/** Plans are drawn to the centimetre; finer digits are only noise from the mouse. */
export const cm = (v: number) => Math.round(v * 100) / 100 + 0;

export const flat = (points: readonly Point[]) => points.flatMap((p) => [cm(p.x), cm(p.y)]);

/** How far `p` is from a polyline, stopping early once it can't be within `reach`. */
export function lineDistance(p: Point, line: readonly number[], reach: number): number {
	let best = Infinity;
	for (let i = 0; i + 3 < line.length; i += 2) {
		const [ax, ay, bx, by] = [line[i], line[i + 1], line[i + 2], line[i + 3]];
		if (Math.min(ax, bx) - reach > p.x || Math.max(ax, bx) + reach < p.x) continue;
		if (Math.min(ay, by) - reach > p.y || Math.max(ay, by) + reach < p.y) continue;
		best = Math.min(best, distance(p, onSegment(p, { x: ax, y: ay }, { x: bx, y: by })));
	}
	return best;
}

export function inside(p: Point, polygon: readonly number[]): boolean {
	let is = false;
	for (let i = 0, j = polygon.length - 2; i < polygon.length; j = i, i += 2) {
		const [ax, ay, bx, by] = [polygon[j], polygon[j + 1], polygon[i], polygon[i + 1]];
		if (ay > p.y !== by > p.y && p.x < ax + ((p.y - ay) / (by - ay)) * (bx - ax)) is = !is;
	}
	return is;
}

export function boxOf(line: readonly number[]): Box {
	const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
	for (let i = 0; i + 1 < line.length; i += 2) {
		box[0] = Math.min(box[0], line[i]);
		box[1] = Math.min(box[1], line[i + 1]);
		box[2] = Math.max(box[2], line[i]);
		box[3] = Math.max(box[3], line[i + 1]);
	}
	return box;
}

const boxes = new WeakMap<readonly number[], Box>();

function knownBox(line: readonly number[]): Box {
	let box = boxes.get(line);
	if (!box) boxes.set(line, (box = boxOf(line)));
	return box;
}

/** What each floor's lines take up. */
export function drawnBoxes(lines: Iterable<Item<'line'>>): Map<string, Box> {
	const out = new Map<string, Box>();
	for (const { fields } of lines) {
		const [x0, y0, x1, y1] = knownBox(fields.points);
		const all = out.get(fields.floor);
		if (!all) {
			out.set(fields.floor, [x0, y0, x1, y1]);
			continue;
		}
		all[0] = Math.min(all[0], x0);
		all[1] = Math.min(all[1], y0);
		all[2] = Math.max(all[2], x1);
		all[3] = Math.max(all[3], y1);
	}
	return out;
}

/** The polylines that come within `reach` of `p`'s surroundings. */
export function near(
	p: Point,
	lines: readonly (readonly number[])[],
	reach: number
): (readonly number[])[] {
	return lines.filter((line) => {
		const box = knownBox(line);
		return (
			p.x > box[0] - reach && p.x < box[2] + reach && p.y > box[1] - reach && p.y < box[3] + reach
		);
	});
}

export function lengthOf(line: readonly number[]): number {
	let sum = 0;
	for (let i = 0; i + 3 < line.length; i += 2)
		sum += Math.hypot(line[i + 2] - line[i], line[i + 3] - line[i + 1]);
	return sum;
}

export type SnapKind = 'corner' | 'line' | 'aligned';

export interface Snap extends Point {
	kind: SnapKind | null;
}

/** Where the segment from `a` to `b` is straight above, below or beside `from`, nearest to `p`. */
function squareOn(p: Point, a: Point, b: Point, from: Point): Point | null {
	const at = (t: number) => ({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
	const found = [(from.x - a.x) / (b.x - a.x), (from.y - a.y) / (b.y - a.y)]
		.filter((t) => t >= 0 && t <= 1)
		.map(at);
	return found.sort((q, r) => distance(p, q) - distance(p, r))[0] ?? null;
}

/**
 * Where a point being drawn lands: on a corner within `reach`, else on a line, else square to the
 * point before it. On a line, a spot that is also square to that point is preferred.
 */
export function snap(
	p: Point,
	lines: Iterable<readonly number[]>,
	reach: number,
	previous?: Point
): Snap {
	let corner: Point | undefined;
	let cornerAt = reach;
	let edge: Point | undefined;
	let square: Point | null = null;
	let edgeAt = reach;
	for (const line of lines) {
		for (let i = 0; i + 1 < line.length; i += 2) {
			const c = { x: line[i], y: line[i + 1] };
			const d = distance(p, c);
			if (d < cornerAt) [corner, cornerAt] = [c, d];
			if (i + 3 >= line.length) continue;
			const end = { x: line[i + 2], y: line[i + 3] };
			const on = onSegment(p, c, end);
			const e = distance(p, on);
			if (e >= edgeAt) continue;
			[edge, edgeAt] = [on, e];
			square = previous ? squareOn(p, c, end, previous) : null;
		}
	}
	if (corner) return { ...corner, kind: 'corner' };
	if (square && distance(p, square) < reach) return { ...square, kind: 'line' };
	if (edge) return { ...edge, kind: 'line' };
	if (previous) {
		if (Math.abs(p.x - previous.x) < reach) return { x: previous.x, y: p.y, kind: 'aligned' };
		if (Math.abs(p.y - previous.y) < reach) return { x: p.x, y: previous.y, kind: 'aligned' };
	}
	return { ...p, kind: null };
}
