import type { AreaUse, Grid, Item, LineLayer } from '@mybicocca/lab-server/protocol';
import type { Fields } from './edits.ts';
import type { Layer, Tool } from './editor.svelte.ts';
import { pointsOf, type Snap } from './geometry.ts';
import { height, toDrawing, toScreen, type Camera, type Point, type Strip } from './stack.ts';
import { decode } from './walkable/rasterise.ts';

const COLOURS = {
	paper: '--surface',
	edge: '--border',
	wall: '--text',
	opening: '--text-subtle',
	stairs: '--text-muted',
	text: '--text',
	muted: '--text-muted',
	accent: '--accent',
	onAccent: '--on-accent',
	halo: '--surface',
	idle: '--text-subtle',
	checkpoint: '--info',
	selected: '--focus',
	bad: '--danger-solid',
	corridor: '--info-solid',
	room: '--success-solid',
	steps: '--warning-graphic',
	lift: '--violet',
	blocked: '--danger-solid'
} as const;

export type Palette = Record<keyof typeof COLOURS, string> & { font: string };

/** The design tokens as colours a canvas takes, for the theme `host` is shown in. */
export function readPalette(host: HTMLElement): Palette {
	const probe = document.createElement('span');
	host.append(probe);
	const style = getComputedStyle(probe);
	const palette = { font: getComputedStyle(host).fontFamily } as Palette;
	for (const [name, token] of Object.entries(COLOURS)) {
		probe.style.color = `var(${token})`;
		palette[name as keyof typeof COLOURS] = style.color;
	}
	probe.remove();
	return palette;
}

export const AREA_COLOURS: Record<AreaUse, keyof typeof COLOURS> = {
	corridor: 'corridor',
	room: 'room',
	stairs: 'steps',
	lift: 'lift',
	blocked: 'blocked'
};

/** In the order of the grid's classes; blocked cells stay clear. */
const GRID_CLASSES: (keyof typeof COLOURS | null)[] = [null, 'corridor', 'room', 'steps', 'lift'];

/** A grid as an image, one pixel a cell, upper edge first. */
export function gridImage(grid: Grid['grid'], palette: Palette): HTMLCanvasElement {
	const canvas = document.createElement('canvas');
	canvas.width = grid.width;
	canvas.height = grid.rows.length;
	const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
	const colours = GRID_CLASSES.map((name) => {
		ctx.clearRect(0, 0, 1, 1);
		if (name) {
			ctx.fillStyle = palette[name];
			ctx.fillRect(0, 0, 1, 1);
		}
		return ctx.getImageData(0, 0, 1, 1).data;
	});
	const image = ctx.createImageData(grid.width, grid.rows.length);
	const cells = decode(grid);
	for (let i = 0; i < cells.length; i++) {
		const y = grid.rows.length - 1 - Math.floor(i / grid.width);
		image.data.set(colours[cells[i]], 4 * (y * grid.width + (i % grid.width)));
	}
	ctx.putImageData(image, 0, 0);
	return canvas;
}

export type FloorPaths = Record<LineLayer, Path2D>;

/** Every floor's lines, in drawing metres, ready to stroke. */
export function pathsOf(
	strips: readonly Strip[],
	lines: Iterable<Item<'line'>>
): Map<string, FloorPaths> {
	const byFloor = new Map(strips.map((s) => [s.floor, s]));
	const paths = new Map<string, FloorPaths>(
		strips.map((s) => [
			s.floor,
			{ walls: new Path2D(), openings: new Path2D(), stairs: new Path2D() }
		])
	);
	for (const { fields } of lines) {
		const strip = byFloor.get(fields.floor);
		if (strip) trace(paths.get(fields.floor)![fields.layer], strip, fields.points);
	}
	return paths;
}

function trace(path: Path2D, strip: Strip, points: readonly number[]): void {
	const y = strip.top + strip.bounds[3];
	path.moveTo(points[0], y - points[1]);
	for (let i = 2; i + 1 < points.length; i += 2) path.lineTo(points[i], y - points[i + 1]);
}

export interface Pen {
	floor: string;
	points: Point[];
	/** Where the next point would land. */
	next: Snap | null;
	closed: boolean;
}

export interface Scene {
	camera: Camera;
	width: number;
	height: number;
	strips: readonly Strip[];
	paths: ReadonlyMap<string, FloorPaths>;
	grids: ReadonlyMap<string, HTMLCanvasElement>;
	gridOrigins: ReadonlyMap<string, Grid['grid']>;
	beacons: readonly Item<'beacon'>[];
	checkpoints: readonly Item<'checkpoint'>[];
	rooms: readonly Item<'room'>[];
	areas: readonly Item<'area'>[];
	lineOf: (id: string) => Item<'line'> | undefined;
	route: Item<'route'> | undefined;
	checkpointOf: (id: string) => Item<'checkpoint'> | undefined;
	/** Beacons that share a broadcast ID with another. */
	doubled: ReadonlySet<string>;
	/** Fields being dragged, by item key. */
	draft: ReadonlyMap<string, Fields>;
	layers: Record<Layer, boolean>;
	selection: ReadonlySet<string>;
	tool: Tool;
	hover: string | null;
	pen: Pen | null;
	box: [Point, Point] | null;
}

const LABEL_SCALE = 6;
const ROOM_SCALE = 14;

export function draw(ctx: CanvasRenderingContext2D, scene: Scene, palette: Palette): void {
	const { camera, strips, layers, selection } = scene;
	const ratio = ctx.canvas.width / scene.width;
	const view = () => ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
	const metres = () =>
		ctx.setTransform(
			ratio * camera.scale,
			0,
			0,
			ratio * camera.scale,
			ratio * camera.x,
			ratio * camera.y
		);
	const onScreen = (s: Strip) =>
		(s.top + height(s)) * camera.scale + camera.y > -40 &&
		s.top * camera.scale + camera.y < scene.height + 40;
	const stripOf = new Map(strips.map((s) => [s.floor, s]));
	const spot = (floor: string | null | undefined, p: Point): Point | null => {
		const strip = floor ? stripOf.get(floor) : undefined;
		return strip ? toScreen(camera, toDrawing(strip, p)) : null;
	};
	const now = <T extends object>(key: string, fields: T): T => {
		const moved = scene.draft.get(key);
		return moved ? { ...fields, ...moved } : fields;
	};

	view();
	ctx.clearRect(0, 0, scene.width, scene.height);
	ctx.lineJoin = 'round';
	ctx.lineCap = 'round';

	metres();
	for (const s of strips) {
		if (!onScreen(s)) continue;
		const pad = 0.6;
		const [x0, , x1] = s.bounds;
		ctx.fillStyle = palette.paper;
		ctx.strokeStyle = palette.edge;
		ctx.lineWidth = 1 / camera.scale;
		ctx.beginPath();
		ctx.roundRect(x0 - pad, s.top - pad, x1 - x0 + 2 * pad, height(s) + 2 * pad, 0.4);
		ctx.fill();
		ctx.stroke();

		const image = scene.grids.get(s.floor);
		const grid = scene.gridOrigins.get(s.floor);
		if (layers.walkable && image && grid) {
			ctx.imageSmoothingEnabled = false;
			ctx.globalAlpha = 0.3;
			const h = grid.rows.length * grid.cell;
			const y = s.top + s.bounds[3] - (grid.y0 + h);
			ctx.drawImage(image, grid.x0, y, grid.width * grid.cell, h);
			ctx.globalAlpha = 1;
		}

		const paths = scene.paths.get(s.floor);
		if (!paths) continue;
		const stroke = (layer: LineLayer, colour: string, px: number, metresWide: number) => {
			if (!layers[layer]) return;
			ctx.strokeStyle = colour;
			ctx.lineWidth = Math.max(px / camera.scale, metresWide);
			ctx.stroke(paths[layer]);
		};
		stroke('stairs', palette.stairs, 0.6, 0.015);
		stroke('openings', palette.opening, 0.7, 0.02);
		stroke('walls', palette.wall, 1, 0.04);
	}

	const selectedLine = (floor: string, points: readonly number[], closed: boolean) => {
		const strip = stripOf.get(floor);
		if (!strip || points.length < 4) return;
		metres();
		const path = new Path2D();
		trace(path, strip, points);
		if (closed) path.closePath();
		ctx.strokeStyle = palette.selected;
		ctx.lineWidth = 3 / camera.scale;
		ctx.stroke(path);
		view();
		if (selection.size > 1) return;
		for (const p of pointsOf(points)) handle(ctx, spot(floor, p)!, palette);
	};

	if (layers.walkable) {
		for (const area of scene.areas) {
			const f = now(`area ${area.id}`, area.fields);
			const strip = stripOf.get(f.floor);
			if (!strip || !onScreen(strip)) continue;
			metres();
			const path = new Path2D();
			trace(path, strip, f.points);
			path.closePath();
			ctx.strokeStyle = palette[AREA_COLOURS[f.use]];
			ctx.lineWidth = 1.5 / camera.scale;
			ctx.setLineDash([5 / camera.scale, 4 / camera.scale]);
			ctx.stroke(path);
			ctx.setLineDash([]);
		}
	}
	for (const key of new Set([...selection, ...(scene.hover ? [scene.hover] : [])])) {
		const [kind, id] = [key.slice(0, key.indexOf(' ')), key.slice(key.indexOf(' ') + 1)];
		if (kind !== 'line' && kind !== 'area') continue;
		const item = kind === 'line' ? scene.lineOf(id) : scene.areas.find((a) => a.id === id);
		if (!item) continue;
		const f = now(key, item.fields);
		if (selection.has(key)) selectedLine(f.floor, f.points, kind === 'area');
		else {
			const strip = stripOf.get(f.floor);
			if (!strip) continue;
			metres();
			const path = new Path2D();
			trace(path, strip, f.points);
			if (kind === 'area') path.closePath();
			ctx.strokeStyle = palette.selected;
			ctx.globalAlpha = 0.45;
			ctx.lineWidth = 4 / camera.scale;
			ctx.stroke(path);
			ctx.globalAlpha = 1;
		}
	}

	view();
	if (layers.rooms) {
		for (const room of scene.rooms) {
			const key = `room ${room.id}`;
			const f = now(key, room.fields);
			const chosen = selection.has(key) || scene.hover === key;
			if (!chosen && (camera.scale < ROOM_SCALE || (!f.number && scene.tool !== 'room'))) continue;
			const at = spot(f.floor, f);
			if (!at) continue;
			label(ctx, palette, at.x, at.y, f.number || f.use || 'room', {
				colour: chosen ? palette.selected : palette.muted,
				weight: 500,
				size: 11
			});
		}
	}

	if (scene.route) {
		const stops = scene.route.fields.checkpoints
			.map((id) => scene.checkpointOf(id))
			.filter((c) => c !== undefined)
			.map((c) => {
				const f = now(`checkpoint ${c.id}`, c.fields);
				return spot(f.floor, f);
			})
			.filter((p) => p !== null);
		ctx.strokeStyle = palette.checkpoint;
		ctx.lineWidth = 2.5;
		ctx.setLineDash([8, 6]);
		ctx.beginPath();
		stops.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
		ctx.stroke();
		ctx.setLineDash([]);
	}

	if (layers.checkpoints) {
		for (const cp of scene.checkpoints) {
			const key = `checkpoint ${cp.id}`;
			const f = now(key, cp.fields);
			const at = spot(f.floor, f);
			if (!at) continue;
			const chosen = selection.has(key);
			cross(ctx, at, chosen ? 8 : 5.5, chosen ? palette.selected : palette.checkpoint, palette, {
				dashed: !f.measured
			});
			if (chosen || scene.hover === key || camera.scale >= LABEL_SCALE)
				label(ctx, palette, at.x, at.y + 16, f.name, {
					colour: chosen ? palette.selected : palette.checkpoint,
					weight: 600,
					size: 11
				});
		}
	}

	if (layers.beacons) {
		for (const beacon of scene.beacons) {
			const key = `beacon ${beacon.id}`;
			const f = now(key, beacon.fields);
			if (f.x == null || f.y == null) continue;
			const at = spot(f.floor, { x: f.x, y: f.y });
			if (!at) continue;
			const chosen = selection.has(key);
			const live = f.status === 'mounted';
			if (chosen) {
				ctx.beginPath();
				ctx.arc(at.x, at.y, 11, 0, 7);
				ctx.strokeStyle = palette.selected;
				ctx.lineWidth = 2.5;
				ctx.stroke();
			}
			ctx.beginPath();
			ctx.arc(at.x, at.y, scene.hover === key ? 7 : 6, 0, 7);
			ctx.fillStyle = live ? palette.accent : palette.paper;
			ctx.fill();
			ctx.lineWidth = 2;
			ctx.strokeStyle = live ? palette.halo : palette.idle;
			ctx.stroke();
			if (scene.doubled.has(beacon.id)) {
				ctx.beginPath();
				ctx.arc(at.x + 6, at.y - 6, 4, 0, 7);
				ctx.fillStyle = palette.bad;
				ctx.fill();
				ctx.strokeStyle = palette.halo;
				ctx.lineWidth = 1.5;
				ctx.stroke();
			}
			if (chosen || scene.hover === key || camera.scale >= LABEL_SCALE)
				label(ctx, palette, at.x, at.y - 16, f.label, {
					colour: live ? palette.text : palette.muted,
					weight: 600,
					size: 12
				});
		}
	}

	floorNames(ctx, scene, palette);
	if (scene.pen) penStroke(ctx, scene.pen, spot, palette);
	if (scene.box) {
		const [a, b] = scene.box;
		ctx.strokeStyle = palette.selected;
		ctx.lineWidth = 1;
		ctx.setLineDash([4, 3]);
		ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
		ctx.setLineDash([]);
	}
}

/** Each floor's name beside it, kept on screen while its floor is. */
function floorNames(ctx: CanvasRenderingContext2D, scene: Scene, palette: Palette): void {
	const { camera, strips } = scene;
	ctx.font = `600 15px ${palette.font}`;
	ctx.textAlign = 'right';
	ctx.textBaseline = 'middle';
	for (const s of strips) {
		const middle = (s.top + height(s) / 2) * camera.scale + camera.y;
		const edge = (s.bounds[0] - 0.6) * camera.scale + camera.x - 12;
		ctx.lineWidth = 4;
		ctx.strokeStyle = palette.halo;
		const least = scene.width < 600 ? 24 : 76;
		const x = Math.max(edge, least);
		if (edge < least) ctx.strokeText(s.floor, x, middle);
		ctx.fillStyle = palette.muted;
		ctx.fillText(s.floor, x, middle);
	}
	ctx.textAlign = 'center';
}

function penStroke(
	ctx: CanvasRenderingContext2D,
	pen: Pen,
	spot: (floor: string, p: Point) => Point | null,
	palette: Palette
): void {
	const all = [...pen.points, ...(pen.next ? [pen.next] : [])]
		.map((p) => spot(pen.floor, p))
		.filter((p) => p !== null);
	ctx.strokeStyle = palette.selected;
	ctx.lineWidth = 2.5;
	ctx.beginPath();
	all.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
	if (pen.closed) ctx.closePath();
	ctx.stroke();
	for (const p of pen.points) handle(ctx, spot(pen.floor, p)!, palette);
	if (!pen.next) return;
	const at = spot(pen.floor, pen.next)!;
	ctx.beginPath();
	if (pen.next.kind === 'corner') ctx.rect(at.x - 6, at.y - 6, 12, 12);
	else if (pen.next.kind === 'line') ctx.arc(at.x, at.y, 6, 0, 7);
	else ctx.arc(at.x, at.y, 3, 0, 7);
	ctx.lineWidth = 2;
	ctx.stroke();
}

function handle(ctx: CanvasRenderingContext2D, at: Point, palette: Palette): void {
	ctx.beginPath();
	ctx.rect(at.x - 3.5, at.y - 3.5, 7, 7);
	ctx.fillStyle = palette.paper;
	ctx.fill();
	ctx.strokeStyle = palette.selected;
	ctx.lineWidth = 1.5;
	ctx.stroke();
}

/** A taped cross; dashed while its spot is only planned. */
function cross(
	ctx: CanvasRenderingContext2D,
	at: Point,
	r: number,
	colour: string,
	palette: Palette,
	{ dashed }: { dashed: boolean }
): void {
	const path = new Path2D();
	path.moveTo(at.x - r, at.y - r);
	path.lineTo(at.x + r, at.y + r);
	path.moveTo(at.x + r, at.y - r);
	path.lineTo(at.x - r, at.y + r);
	ctx.strokeStyle = palette.halo;
	ctx.lineWidth = 5;
	ctx.stroke(path);
	if (dashed) ctx.setLineDash([3, 3]);
	ctx.strokeStyle = colour;
	ctx.lineWidth = 2.25;
	ctx.stroke(path);
	ctx.setLineDash([]);
}

function label(
	ctx: CanvasRenderingContext2D,
	palette: Palette,
	x: number,
	y: number,
	text: string,
	{ colour, weight, size }: { colour: string; weight: number; size: number }
): void {
	ctx.font = `${weight} ${size}px ${palette.font}`;
	ctx.textAlign = 'center';
	ctx.textBaseline = 'middle';
	ctx.lineWidth = 3.5;
	ctx.strokeStyle = palette.halo;
	ctx.strokeText(text, x, y);
	ctx.fillStyle = colour;
	ctx.fillText(text, x, y);
}
