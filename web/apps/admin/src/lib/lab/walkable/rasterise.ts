import type { AreaUse, Grid, LineLayer } from '@mybicocca/lab-server/protocol';

/** One floor as the walkable areas need it, in plan metres. */
export interface FloorPlan {
	level: number;
	bounds: [number, number, number, number];
	lines: { layer: LineLayer; points: number[] }[];
	rooms: { number: string; use: string; x: number; y: number }[];
	/** In the order they are painted. */
	areas: { use: AreaUse; points: number[] }[];
}

export interface Walkable {
	grid: Grid['grid'];
	/** Rooms whose area is implausibly big: a gap in their walls lets it spill into the next one. */
	leaks: { number: string; x: number; y: number; squareMetres: number }[];
}

const CELL = 0.1;
const PAD = 0.5;
const DOOR_SWING_M = 1.2;
const LIFT_RADIUS_M = 1;
const LEAK_M2 = 150;
/** Half the side of the square around a room's label from which its area grows, in cells. */
const SEED = 4;

const BLOCKED = 0;
const CORRIDOR = 1;
const ROOM = 2;
const STAIRS = 3;
const LIFT = 4;
const LETTERS = '.crsl';

const CLASS_OF_USE: Record<string, number> = {
	corridor: CORRIDOR,
	atrium: CORRIDOR,
	stairs: STAIRS,
	lift: LIFT
};
const CLASS_OF_AREA: Record<AreaUse, number> = {
	blocked: BLOCKED,
	corridor: CORRIDOR,
	room: ROOM,
	stairs: STAIRS,
	lift: LIFT
};

const round1 = (v: number) => Math.round(v * 10) / 10;

/** A bitmap over the floor; everything outside it is ignored. */
class Mask {
	readonly w: number;
	readonly h: number;
	readonly on: Uint8Array;

	constructor(w: number, h: number) {
		this.w = w;
		this.h = h;
		this.on = new Uint8Array(w * h);
	}

	set(x: number, y: number): void {
		if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.on[y * this.w + x] = 1;
	}

	/** Bresenham's line, stepping like Pillow's so the areas equal those of labtools' old script. */
	line(x0: number, y0: number, x1: number, y1: number): void {
		const dx = Math.abs(x1 - x0);
		const dy = Math.abs(y1 - y0);
		const xs = x1 < x0 ? -1 : 1;
		const ys = y1 < y0 ? -1 : 1;
		const flat = dx > dy;
		const long = flat ? dx : dy;
		const short = flat ? dy : dx;
		let e = 2 * short - long;
		for (let i = 0; i < long; i++) {
			this.set(x0, y0);
			if (e >= 0) {
				if (flat) y0 += ys;
				else x0 += xs;
				e -= 2 * long;
			}
			e += 2 * short;
			if (flat) x0 += xs;
			else y0 += ys;
		}
		this.set(x1, y1);
	}
}

/** Everything reachable from `seeds` through free cells, four ways. */
function flood(seeds: Iterable<number>, free: (i: number) => boolean, w: number, h: number) {
	const reached = new Uint8Array(w * h);
	const stack: number[] = [];
	const visit = (i: number) => {
		if (reached[i] || !free(i)) return;
		reached[i] = 1;
		stack.push(i);
	};
	for (const i of seeds) visit(i);
	while (stack.length > 0) {
		const i = stack.pop()!;
		const x = i % w;
		if (x > 0) visit(i - 1);
		if (x < w - 1) visit(i + 1);
		if (i >= w) visit(i - w);
		if (i < w * (h - 1)) visit(i + w);
	}
	return reached;
}

function neighbours(i: number, w: number, h: number): number[] {
	const x = i % w;
	const out: number[] = [];
	if (i >= w) out.push(i - w);
	if (i < w * (h - 1)) out.push(i + w);
	if (x > 0) out.push(i - 1);
	if (x < w - 1) out.push(i + 1);
	return out;
}

/** Works out where a person can walk on a floor, and what kind of place each spot is. */
export function rasterise(plan: FloorPlan): Walkable {
	const [bx0, by0, bx1, by1] = plan.bounds;
	const x0 = round1(bx0 - PAD);
	const y0 = round1(by0 - PAD);
	const w = Math.trunc((bx1 + PAD - x0) / CELL) + 1;
	const h = Math.trunc((by1 + PAD - y0) / CELL) + 1;
	const col = (x: number) => Math.trunc((x - x0) / CELL);
	const row = (y: number) => Math.trunc((y - y0) / CELL);

	const drawn = { walls: new Mask(w, h), openings: new Mask(w, h), stairs: new Mask(w, h) };
	for (const { layer, points } of plan.lines) {
		for (let i = 0; i + 3 < points.length; i += 2)
			drawn[layer].line(col(points[i]), row(points[i + 1]), col(points[i + 2]), row(points[i + 3]));
	}
	const walls = drawn.walls.on;
	const openings = drawn.openings.on;

	// The plan's outline closes corridors that end in an outside door.
	const outline = new Mask(w, h);
	const [left, top, right, bottom] = [col(bx0), row(by0), col(bx1), row(by1)];
	outline.line(left, top, right, top);
	outline.line(left, bottom, right, bottom);
	outline.line(left, top, left, bottom);
	outline.line(right, top, right, bottom);
	const border: number[] = [];
	for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x);
	for (let y = 0; y < h; y++) border.push(y * w, y * w + w - 1);
	const outside = flood(border, (i) => !walls[i] && !openings[i] && !outline.on[i], w, h);

	let grid = new Uint8Array(w * h);
	const leaks: Walkable['leaks'] = [];
	const classOf = (use: string) => CLASS_OF_USE[use] ?? ROOM;
	const closed = (i: number) => !walls[i] && !openings[i] && !outside[i];
	// Where two spill into each other the later one wins: stairs over rooms, corridors over both.
	const rank = (c: number) => (c === CORRIDOR ? 1 : c === STAIRS ? 0.5 : 0);
	const rooms = [...plan.rooms].sort((a, b) => rank(classOf(a.use)) - rank(classOf(b.use)));
	for (const room of rooms) {
		const code = classOf(room.use);
		const [cx, cy] = [col(room.x), row(room.y)];
		const seeds: number[] = [];
		for (let y = Math.max(cy - SEED, 0); y <= Math.min(cy + SEED, h - 1); y++)
			for (let x = Math.max(cx - SEED, 0); x <= Math.min(cx + SEED, w - 1); x++)
				seeds.push(y * w + x);
		const region = flood(seeds, closed, w, h);
		let cells = 0;
		for (let i = 0; i < region.length; i++) {
			if (!region[i]) continue;
			grid[i] = code;
			cells++;
		}
		const squareMetres = Math.round(cells * CELL * CELL);
		if (code !== CORRIDOR && cells * CELL * CELL > LEAK_M2)
			leaks.push({ number: room.number, x: room.x, y: room.y, squareMetres });
	}

	// Open staircases share the corridor's region: the drawn steps tell them apart.
	let steps = drawn.stairs.on;
	for (let n = 0; n < 2; n++) {
		const wider = steps.slice();
		for (let i = 0; i < steps.length; i++)
			if (steps[i]) for (const j of neighbours(i, w, h)) wider[j] = 1;
		steps = wider;
	}
	for (let i = 0; i < grid.length; i++) if (steps[i] && grid[i]) grid[i] = STAIRS;

	for (const room of plan.rooms) {
		if (classOf(room.use) !== LIFT) continue;
		for (let y = 0; y < h; y++)
			for (let x = 0; x < w; x++) {
				const far = (y * CELL + y0 - room.y) ** 2 + (x * CELL + x0 - room.x) ** 2;
				if (far < LIFT_RADIUS_M ** 2 && grid[y * w + x]) grid[y * w + x] = LIFT;
			}
	}

	// Door swings and thresholds take the class of the region they touch.
	for (let n = 0; n < Math.trunc(DOOR_SWING_M / CELL); n++) {
		const next = grid.slice();
		for (let i = 0; i < grid.length; i++) {
			if (grid[i] || walls[i] || outside[i]) continue;
			for (const j of neighbours(i, w, h)) {
				if (!grid[j]) continue;
				next[i] = grid[j];
				break;
			}
		}
		grid = next;
	}

	for (const area of plan.areas) paint(grid, w, h, area.points, CLASS_OF_AREA[area.use], x0, y0);

	const rows: string[] = [];
	for (let y = 0; y < h; y++) rows.push(encode(grid.subarray(y * w, (y + 1) * w)));
	return { grid: { floor: plan.level, x0, y0, cell: CELL, width: w, rows }, leaks };
}

/** Gives every cell whose centre is inside the polygon a class. */
function paint(
	grid: Uint8Array,
	w: number,
	h: number,
	points: number[],
	code: number,
	x0: number,
	y0: number
): void {
	for (let y = 0; y < h; y++) {
		const cy = y0 + (y + 0.5) * CELL;
		const crossings: number[] = [];
		for (let i = 0, j = points.length - 2; i < points.length; j = i, i += 2) {
			const [ax, ay, bx, by] = [points[j], points[j + 1], points[i], points[i + 1]];
			if (ay > cy !== by > cy) crossings.push(ax + ((cy - ay) / (by - ay)) * (bx - ax));
		}
		crossings.sort((a, b) => a - b);
		for (let k = 0; k + 1 < crossings.length; k += 2) {
			const from = Math.max(Math.ceil((crossings[k] - x0) / CELL - 0.5), 0);
			const to = Math.min(Math.ceil((crossings[k + 1] - x0) / CELL - 0.5), w);
			if (from < to) grid.fill(code, y * w + from, y * w + to);
		}
	}
}

/** Run lengths and classes: "120.3c18r". */
function encode(row: Uint8Array): string {
	let out = '';
	for (let i = 0; i < row.length;) {
		let end = i + 1;
		while (end < row.length && row[end] === row[i]) end++;
		out += `${end - i}${LETTERS[row[i]]}`;
		i = end;
	}
	return out;
}

/** The classes of a grid's cells, row after row, as `LETTERS` positions. */
export function decode(grid: Grid['grid']): Uint8Array {
	const out = new Uint8Array(grid.width * grid.rows.length);
	grid.rows.forEach((row, y) => {
		let x = y * grid.width;
		for (const [, count, letter] of row.matchAll(/(\d+)([.crsl])/g)) {
			out.fill(LETTERS.indexOf(letter), x, x + Number(count));
			x += Number(count);
		}
	});
	return out;
}
