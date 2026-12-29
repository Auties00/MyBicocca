import type { Item, Kind } from '@mybicocca/lab-server/protocol';
import type { Layer } from './editor.svelte.ts';
import { distance, inside, lineDistance, near, pointsOf } from './geometry.ts';
import type { Point } from './stack.ts';

/** What can be clicked on one floor. */
export interface Clickable {
	beacons: readonly Item<'beacon'>[];
	checkpoints: readonly Item<'checkpoint'>[];
	rooms: readonly Item<'room'>[];
	areas: readonly Item<'area'>[];
	lines: readonly Item<'line'>[];
}

/** The key of the topmost item at `p`, looking up to `reach` metres around it, or as far as told. */
export function hit(
	p: Point,
	floor: Clickable,
	layers: Record<Layer, boolean>,
	reach: number,
	roomsReach: number,
	beaconsReach: number
): string | null {
	const closest = <K extends Kind>(
		items: readonly Item<K>[],
		at: (i: Item<K>) => Point,
		r: number
	) => {
		let best: Item<K> | null = null;
		for (const item of items) {
			const d = distance(p, at(item));
			if (d < r) [best, r] = [item, d];
		}
		return best && `${best.kind} ${best.id}`;
	};
	if (layers.beacons) {
		const key = closest(floor.beacons, (b) => ({ x: b.fields.x!, y: b.fields.y! }), beaconsReach);
		if (key) return key;
	}
	if (layers.checkpoints) {
		const key = closest(floor.checkpoints, (c) => c.fields, reach);
		if (key) return key;
	}
	if (layers.rooms) {
		const key = closest(floor.rooms, (r) => r.fields, roomsReach);
		if (key) return key;
	}
	const shown = floor.lines.filter((l) => layers[l.fields.layer]);
	const close = new Set(
		near(
			p,
			shown.map((l) => l.fields.points),
			reach
		)
	);
	let line: string | null = null;
	let r = reach / 2;
	for (const l of shown) {
		if (!close.has(l.fields.points)) continue;
		const d = lineDistance(p, l.fields.points, r);
		if (d < r) [line, r] = [`line ${l.id}`, d];
	}
	if (line || !layers.walkable) return line;
	const area = floor.areas
		.toSorted((a, b) => b.fields.order - a.fields.order)
		.find((a) => inside(p, a.fields.points));
	return area ? `area ${area.id}` : null;
}

/** Which corner of a line is at `p`. */
export function cornerAt(p: Point, points: readonly number[], reach: number): number | null {
	let best: number | null = null;
	pointsOf(points).forEach((c, i) => {
		const d = distance(p, c);
		if (d < reach) [best, reach] = [i, d];
	});
	return best;
}
