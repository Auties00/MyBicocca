import type { AnyItem, AreaUse, Grid, Item, LineLayer } from '@mybicocca/lab-server/protocol';
import { AVATAR_INK, avatarColour, HUES } from '#lib/ui/avatar.ts';
import type { Fields } from './edits.ts';
import type { Layer, Tool } from './editor.svelte.ts';
import { haloOf, haloPath, haloShare } from './beacon/halo.ts';
import { pointsOf, type Snap } from './geometry.ts';
import {
	CHOSEN_MARK,
	facesBefore,
	facesBeside,
	MARKS,
	TAG,
	type FaceLook,
	type Sprites,
	type TextStyle
} from './marks.ts';
import { height, toDrawing, toScreen, type Camera, type Point, type Strip } from './stack.ts';
import { decode } from './walkable/rasterise.ts';

const COLOURS = {
	paper: '--map-paper',
	ground: '--map-ground',
	edge: '--map-edge',
	wall: '--map-wall',
	opening: '--map-opening',
	stairs: '--map-stairs',
	text: '--text',
	muted: '--map-text',
	accent: '--accent',
	onAccent: '--on-accent',
	tag: '--surface-raised',
	selected: '--accent-text',
	warning: '--warning-graphic',
	halo: '--halo',
	haloLine: '--halo-line',
	haloHover: '--halo-hover',
	haloHoverLine: '--halo-hover-line',
	haloOff: '--halo-off',
	haloOffLine: '--halo-off-line',
	dot: '--halo-dot',
	shadow: '--case-shadow',
	tape: '--tape',
	tapeEdge: '--tape-edge',
	tapeText: '--tape-text',
	corridor: '--area-corridor',
	room: '--area-room',
	steps: '--area-stairs',
	lift: '--area-lift',
	blocked: '--danger-solid'
} as const;

export type Palette = Record<keyof typeof COLOURS, string> & {
	font: string;
	/** For the codes of beacons. */
	mono: string;
	/** The colour of each person without a picture, by hue. */
	faces: ReadonlyMap<number, string>;
	onFace: string;
};

/** The design tokens as colours a canvas takes, for the theme `host` is shown in. */
export function readPalette(host: HTMLElement): Palette {
	const probe = document.createElement('span');
	host.append(probe);
	const style = getComputedStyle(probe);
	const { fontFamily: font } = getComputedStyle(host);
	const palette = { font, mono: style.getPropertyValue('--font-mono') } as Palette;
	const read = (colour: string) => {
		probe.style.color = colour;
		return style.color;
	};
	for (const [name, token] of Object.entries(COLOURS))
		palette[name as keyof typeof COLOURS] = read(`var(${token})`);
	palette.faces = new Map(HUES.map((hue) => [hue, read(avatarColour(hue))]));
	palette.onFace = read(AVATAR_INK);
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
	/** For each beacon that shares a broadcast ID, the ids of the others. */
	doubled: ReadonlyMap<string, readonly string[]>;
	beaconOf: (id: string) => Item<'beacon'> | undefined;
	/** How large beacons are now, one of `MARKS`. */
	mark: number;
	/** Where the names that fit go, from the middle of their marks. */
	names: ReadonlyMap<string, Point>;
	/** Keys of items with changes that aren't saved yet. */
	waiting: ReadonlySet<string>;
	/** Who else has which item open, by its key. */
	open: ReadonlyMap<string, readonly FaceLook[]>;
	/** An item pointed out for a moment, `t` of the way through. */
	pulse: { key: string; colour: string; t: number } | null;
	find: (key: string) => AnyItem | undefined;
	/** Room left beside the drawing for the floors' names. */
	left: number;
	/** Fields being dragged, by item key. */
	draft: ReadonlyMap<string, Fields>;
	layers: Record<Layer, boolean>;
	selection: ReadonlySet<string>;
	/** How large the chosen beacon is now, of the size it springs up to. */
	grown: number;
	tool: Tool;
	hover: string | null;
	pen: Pen | null;
	box: [Point, Point] | null;
}

/** The sizes and weights of what is written on the map. */
export const WRITING = {
	beacon: { weight: 700, size: 12 },
	checkpoint: { weight: 500, size: 11 },
	room: { weight: 500, size: 11 }
} as const;

export function draw(
	ctx: CanvasRenderingContext2D,
	scene: Scene,
	palette: Palette,
	sprites: Sprites
): void {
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
	const visible = (p: Point, r = 40) =>
		p.x > -r && p.y > -r && p.x < scene.width + r && p.y < scene.height + r;
	const write = (text: string, at: Point, style: Omit<TextStyle, 'ground'>) =>
		sprites.put(ctx, sprites.text(text, { ...style, ground: palette.paper }), at);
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
			const chosen = selection.has(key) || scene.hover === key;
			if (!chosen && !scene.names.has(key)) continue;
			const f = now(key, room.fields);
			const at = spot(f.floor, f);
			if (at && visible(at))
				write(f.number || f.use || 'room', at, {
					...WRITING.room,
					colour: chosen ? palette.selected : palette.muted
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
		const path = new Path2D();
		stops.forEach((p, i) => (i ? path.lineTo(p.x, p.y) : path.moveTo(p.x, p.y)));
		ctx.strokeStyle = palette.paper;
		ctx.lineWidth = 6;
		ctx.stroke(path);
		ctx.strokeStyle = palette.tapeText;
		ctx.lineWidth = 2.5;
		ctx.setLineDash([8, 6]);
		ctx.stroke(path);
		ctx.setLineDash([]);
	}

	if (layers.checkpoints) {
		const px = scene.mark === MARKS.dot ? 11 : 15;
		for (const cp of scene.checkpoints) {
			const key = `checkpoint ${cp.id}`;
			const f = now(key, cp.fields);
			const at = spot(f.floor, f);
			if (!at || !visible(at)) continue;
			const chosen = selection.has(key);
			const large = chosen || scene.hover === key;
			const size = large ? 19 : px;
			sprites.put(ctx, sprites.cross(size, !!f.measured, chosen, scene.waiting.has(key)), at);
			const name = scene.names.get(key) ?? (large ? { x: 0, y: 18 } : null);
			if (name)
				write(f.name, plus(at, name, large ? 4 : 0), {
					...WRITING.checkpoint,
					colour: chosen ? palette.selected : palette.tapeText
				});
		}
	}

	/** Several chosen ones stay small, or they would cover each other and the plan. */
	const markPx = (key: string) => {
		if (!key.startsWith('beacon ')) return scene.mark === MARKS.dot ? 11 : 15;
		if (selection.has(key))
			return selection.size > 1 ? Math.max(scene.mark, MARKS.small) : CHOSEN_MARK;
		return scene.hover === key ? MARKS.whole : scene.mark;
	};

	if (layers.beacons) {
		const place = (beacon: Item<'beacon'>) => {
			const f = now(`beacon ${beacon.id}`, beacon.fields);
			return f.x == null || f.y == null ? null : spot(f.floor, { x: f.x, y: f.y });
		};
		ctx.strokeStyle = palette.warning;
		ctx.lineWidth = 2;
		ctx.setLineDash([1, 5]);
		for (const [id, others] of scene.doubled) {
			for (const other of others) {
				if (id > other) continue;
				const [a, b] = [id, other].map((i) => scene.beaconOf(i)).map((i) => i && place(i));
				if (!a || !b) continue;
				ctx.beginPath();
				ctx.moveTo(a.x, a.y);
				ctx.lineTo(b.x, b.y);
				ctx.stroke();
			}
		}
		ctx.setLineDash([]);

		const show = (beacon: Item<'beacon'>) => {
			const at = place(beacon);
			if (!at || !visible(at)) return;
			const key = `beacon ${beacon.id}`;
			const chosen = selection.has(key);
			const pointed = scene.hover === key;
			const up = beacon.fields.status === 'mounted';
			const large = chosen || pointed;
			const px = markPx(key);
			const look = chosen ? 'chosen' : pointed ? 'hover' : up ? 'rest' : 'off';
			const waiting = scene.waiting.has(key);
			const from = scene.draft.has(key) && beacon.fields.x != null && beacon.fields.y != null;
			if (from) {
				const was = spot(beacon.fields.floor, { x: beacon.fields.x!, y: beacon.fields.y! });
				if (was) moving(ctx, was, at, beacon.id, px, palette);
			}
			const grown = px === CHOSEN_MARK ? scene.grown : 1;
			sprites.put(ctx, sprites.beacon(beacon.id, px, look, waiting), at, grown);
			if (scene.doubled.has(beacon.id))
				sprites.put(ctx, sprites.warning(), { x: at.x + px * 0.42, y: at.y - px * 0.4 });
			const name = scene.names.get(key) ?? (large ? { x: 0, y: scene.mark / 2 + 10 } : null);
			if (name)
				write(beacon.fields.label, plus(at, name, (px - scene.mark) / 2), {
					...WRITING.beacon,
					colour: chosen ? palette.selected : up || pointed ? palette.text : palette.muted
				});
			const { code } = beacon.fields;
			if (!code) return;
			const over = scene.mark / 2 + TAG.height / 2 + 3;
			const tag =
				scene.names.get(`code ${beacon.id}`) ??
				(large ? { x: 0, y: name && name.y < 0 ? over : -over } : null);
			if (tag) sprites.put(ctx, sprites.tag(code, chosen), plus(at, tag, (px - scene.mark) / 2));
		};
		const above: Item<'beacon'>[] = [];
		for (const beacon of scene.beacons) {
			const key = `beacon ${beacon.id}`;
			if (selection.has(key) || scene.hover === key) above.push(beacon);
			else show(beacon);
		}
		above.forEach(show);
	}

	/** Where an item is on screen, how large its mark is, and its outline if it has one. */
	const placeOf = (key: string): { at: Point; px: number; outline?: Point[] } | null => {
		const item = scene.find(key);
		if (!item) return null;
		if (item.kind === 'route') {
			const first = item.fields.checkpoints.find((id) => scene.checkpointOf(id));
			return first ? placeOf(`checkpoint ${first}`) : null;
		}
		if (item.kind === 'line' || item.kind === 'area') {
			const f = now(key, item.fields);
			const outline = pointsOf(f.points)
				.map((p) => spot(f.floor, p))
				.filter((p) => p !== null);
			if (item.kind === 'area' && outline.length > 0) outline.push(outline[0]);
			const [xs, ys] = [outline.map((p) => p.x), outline.map((p) => p.y)];
			const middle = (v: number[]) => (Math.min(...v) + Math.max(...v)) / 2;
			return outline.length > 0 ? { at: { x: middle(xs), y: middle(ys) }, px: 0, outline } : null;
		}
		if (item.kind !== 'beacon' && item.kind !== 'checkpoint' && item.kind !== 'room') return null;
		const f = now(key, item.fields);
		const at = f.x == null || f.y == null ? null : spot(f.floor, { x: f.x, y: f.y });
		return at && { at, px: markPx(key) };
	};
	const onLayer = (key: string): boolean => {
		const item = scene.find(key);
		switch (item?.kind) {
			case 'beacon':
				return layers.beacons;
			case 'checkpoint':
			case 'route':
				return layers.checkpoints;
			case 'room':
				return layers.rooms;
			case 'line':
				return layers[item.fields.layer];
			default:
				return layers.walkable;
		}
	};
	const follow = (points: readonly Point[]) => {
		ctx.beginPath();
		points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
	};

	for (const [key, faces] of scene.open) {
		const place = onLayer(key) ? placeOf(key) : null;
		if (!place) continue;
		const { at, px, outline } = place;
		const item = scene.find(key);
		const large = selection.has(key) || scene.hover === key;
		const name = item?.kind === 'room' ? item.fields.number || item.fields.use || 'room' : null;
		const unnamed = name !== null && !scene.names.has(key);
		ctx.strokeStyle = faces[0].colour;
		ctx.lineWidth = 2;
		if (outline) {
			follow(outline);
			ctx.stroke();
		}
		if ((scene.mark === MARKS.dot || unnamed) && !large) {
			if (outline) continue;
			ctx.beginPath();
			ctx.arc(at.x, at.y, px / 2 + 3.5, 0, 7);
			ctx.stroke();
			continue;
		}
		const { weight, size } = WRITING.room;
		const spots =
			name === null
				? facesBeside(px, faces.length)
				: facesBefore(sprites.width(name, weight, size), faces.length);
		// From the back, so the first one is whole.
		for (let i = spots.length - 1; i >= 0; i--) {
			const more = i === 2 && faces.length > 3 ? faces.length - 2 : null;
			sprites.put(ctx, sprites.face(more ?? faces[i]), {
				x: at.x + spots[i].x,
				y: at.y + spots[i].y
			});
		}
	}

	const pulsing = scene.pulse && placeOf(scene.pulse.key);
	if (scene.pulse && pulsing) {
		const wave = (scene.pulse.t * 2) % 1;
		ctx.strokeStyle = scene.pulse.colour;
		ctx.lineWidth = 3;
		ctx.globalAlpha = 1 - wave ** 2;
		if (pulsing.outline) follow(pulsing.outline);
		else {
			ctx.beginPath();
			ctx.arc(pulsing.at.x, pulsing.at.y, pulsing.px / 2 + 5 + 16 * wave, 0, 7);
		}
		ctx.stroke();
		ctx.globalAlpha = 1;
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

/** A name's spot, pushed `more` further from its mark. */
function plus(at: Point, name: Point, more: number): Point {
	return {
		x: at.x + name.x + Math.sign(name.x) * more,
		y: at.y + name.y + Math.sign(name.y) * more
	};
}

/** Where a dragged beacon was, and a crosshair on where it is now. */
function moving(
	ctx: CanvasRenderingContext2D,
	was: Point,
	at: Point,
	id: string,
	px: number,
	palette: Palette
): void {
	ctx.strokeStyle = palette.selected;
	ctx.lineWidth = 1.5;
	ctx.setLineDash([4, 4]);
	ctx.beginPath();
	ctx.moveTo(was.x, was.y);
	ctx.lineTo(at.x, at.y);
	ctx.stroke();
	ctx.save();
	ctx.translate(was.x, was.y);
	ctx.stroke(new Path2D(haloPath(haloOf(id), (px / 2) * haloShare(0))));
	ctx.restore();
	ctx.setLineDash([]);
	const [near, far] = [px / 2 + 2, px / 2 + 14];
	ctx.beginPath();
	for (const [x, y] of [
		[1, 0],
		[-1, 0],
		[0, 1],
		[0, -1]
	]) {
		ctx.moveTo(at.x + x * near, at.y + y * near);
		ctx.lineTo(at.x + x * far, at.y + y * far);
	}
	ctx.stroke();
}

/** Each floor's name beside it, kept on screen while its floor is. */
function floorNames(ctx: CanvasRenderingContext2D, scene: Scene, palette: Palette): void {
	const { camera, strips } = scene;
	ctx.font = `700 15px ${palette.font}`;
	ctx.textAlign = 'right';
	ctx.textBaseline = 'middle';
	for (const s of strips) {
		const middle = (s.top + height(s) / 2) * camera.scale + camera.y;
		const edge = (s.bounds[0] - 0.6) * camera.scale + camera.x - 12;
		ctx.lineWidth = 4;
		ctx.strokeStyle = palette.ground;
		const least = scene.left - 24;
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
