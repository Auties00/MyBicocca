import type { Item } from '@mybicocca/lab-server/protocol';
import { haloOf, haloPath, haloShare } from './beacon/halo.ts';
import { beaconModel } from './beacon/model.svelte.ts';
import type { Palette } from './draw.ts';
import type { Point } from './stack.ts';

/** How large beacons are drawn on the map, in pixels: whole, small, or only a dot. */
export const MARKS = { whole: 40, small: 24, dot: 9 } as const;
export const CHOSEN_MARK = 50;

/**
 * How far apart the beacons of a building stand, in metres: three in four have more room than this
 * to their nearest neighbour.
 */
export function spacingOf(beacons: Iterable<Item<'beacon'>>): number {
	const byFloor = Map.groupBy(beacons, (b) => b.fields.floor);
	const nearest = [...byFloor.values()].flatMap((on) =>
		on.map((a) => {
			let best = Infinity;
			for (const b of on) {
				if (b === a) continue;
				best = Math.min(best, Math.hypot(a.fields.x! - b.fields.x!, a.fields.y! - b.fields.y!));
			}
			return best;
		})
	);
	return nearest.sort((a, b) => a - b)[Math.floor(nearest.length / 4)] ?? Infinity;
}

/** How many metres of the plan a mark may cover before it has to shrink. */
const COVERS_M = { whole: 2.9, small: 3.6 };

/** One size for all of them, so the map doesn't look patchy: the largest that leaves air between. */
export function markSize(spacing: number, scale: number): number {
	const fits = (px: number, air: number, most: number) =>
		spacing * scale >= px * air && px <= most * scale;
	if (fits(MARKS.whole, 1.7, COVERS_M.whole)) return MARKS.whole;
	return fits(MARKS.small, 1.35, COVERS_M.small) ? MARKS.small : MARKS.dot;
}

export interface Named {
	key: string;
	/** On the drawing, in metres. */
	at: Point;
	text: string;
	/** Of the text, in pixels. */
	width: number;
	height: number;
	/** Half the size of the mark the name belongs to; 0 where the name is all there is. */
	reach: number;
	/** How many faces are beside the mark, which names must not cover. */
	faces?: number;
	/** Whether a warning is on the mark's upper right. */
	flagged?: boolean;
	/** A beacon's code, which goes above the mark rather than below. */
	above?: boolean;
}

/** Someone who has an item open, as drawn on the map. */
export interface FaceLook {
	id: string;
	initials: string;
	colour: string;
	picture: HTMLImageElement | undefined;
}

/** A beacon's code on the map, in pixels. */
export const TAG = { size: 10.5, height: 16 } as const;

export const FACE = 18;
const FACE_STEP = 12;
const MOST_FACES = 2;

/** How much of a line they take up when they stand before a name. */
export const facesWidth = (count: number) =>
	FACE + 4 + (Math.min(count, MOST_FACES + 1) - 1) * FACE_STEP;

/** Where the faces go before a name that is `width` pixels wide. */
export const facesBefore = (width: number, count: number): Point[] =>
	Array.from({ length: Math.min(count, MOST_FACES + 1) }, (_, i) => ({
		x: -width / 2 - FACE / 2 - 4 - i * FACE_STEP,
		y: 0
	}));

/** Where the faces beside a mark of `px` pixels go, from its middle: up on the left. */
export function facesBeside(px: number, count: number): Point[] {
	const out = px * 0.3 + 6;
	return Array.from({ length: Math.min(count, MOST_FACES + 1) }, (_, i) => ({
		x: -out - i * FACE_STEP,
		y: -out
	}));
}

const CELL = 64;

/**
 * Finds each name a free spot beside its mark, first come first served, and leaves out those without
 * one. The result is how far each name's middle is from its mark. Names that don't overlap at one
 * scale don't at a larger one either.
 */
export function placeNames(names: readonly Named[], scale: number): Map<string, Point> {
	const cells = new Map<string, [number, number, number, number][]>();
	const near = function* (x0: number, y0: number, x1: number, y1: number) {
		for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
			for (let j = Math.floor(y0 / CELL); j <= Math.floor(y1 / CELL); j++) yield `${i} ${j}`;
	};
	const take = (box: [number, number, number, number]) => {
		for (const cell of near(...box)) {
			const there = cells.get(cell);
			if (there) there.push(box);
			else cells.set(cell, [box]);
		}
	};
	const free = ([x0, y0, x1, y1]: [number, number, number, number]) => {
		for (const cell of near(x0, y0, x1, y1))
			for (const [a, b, c, d] of cells.get(cell) ?? [])
				if (x0 < c && a < x1 && y0 < d && b < y1) return false;
		return true;
	};
	for (const { at, reach, faces = 0, flagged, above } of names) {
		if (!reach || above) continue;
		const [x, y] = [at.x * scale, at.y * scale];
		if (flagged) {
			const [fx, fy] = [x + reach * 0.84, y - reach * 0.8];
			take([fx - 7, fy - 7, fx + 7, fy + 7]);
		}
		const half = FACE / 2 + 1;
		for (const f of facesBeside(2 * reach, faces))
			take([x + f.x - half, y + f.y - half, x + f.x + half, y + f.y + half]);
		const r = reach * 0.8;
		take([x - r, y - r, x + r, y + r]);
	}
	const placed = new Map<string, Point>();
	for (const { key, at, width: w, height: h, reach, above } of names) {
		// A code clears the warning on its mark's corner.
		const down = above ? -(reach + h / 2 + 3) : reach + h / 2 + 1;
		const aside = reach + w / 2 + 3;
		const spots = reach
			? [
					[0, down],
					[0, -down],
					[aside, 0],
					[-aside, 0]
				]
			: [[0, 0]];
		for (const [dx, dy] of spots) {
			const [x, y] = [at.x * scale + dx, at.y * scale + dy];
			const box: [number, number, number, number] = [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
			if (!free(box)) continue;
			take(box);
			placed.set(key, { x: dx, y: dy });
			break;
		}
	}
	return placed;
}

export type Look = 'rest' | 'hover' | 'chosen' | 'off';

export interface TextStyle {
	colour: string;
	/** What it is written on, drawn around the letters. */
	ground: string;
	weight: number;
	size: number;
}

const MOST = 3000;

/** Everything small on the map, each drawn once for a theme and screen and copied from then on. */
export class Sprites {
	readonly #made = new Map<string, HTMLCanvasElement>();
	readonly #widths = new Map<string, number>();
	readonly #ruler = document.createElement('canvas').getContext('2d')!;
	readonly #palette: Palette;
	readonly #ratio: number;

	constructor(palette: Palette, ratio: number) {
		this.#palette = palette;
		this.#ratio = ratio;
	}

	#sprite(
		key: string,
		width: number,
		height: number,
		paint: (ctx: CanvasRenderingContext2D) => void
	): HTMLCanvasElement {
		const known = this.#made.get(key);
		if (known) return known;
		const canvas = document.createElement('canvas');
		canvas.width = Math.ceil(width * this.#ratio);
		canvas.height = Math.ceil(height * this.#ratio);
		const ctx = canvas.getContext('2d')!;
		ctx.setTransform(
			this.#ratio,
			0,
			0,
			this.#ratio,
			Math.round(canvas.width / 2),
			Math.round(canvas.height / 2)
		);
		ctx.lineJoin = 'round';
		ctx.lineCap = 'round';
		paint(ctx);
		if (this.#made.size > MOST) this.#made.clear();
		this.#made.set(key, canvas);
		return canvas;
	}

	/** Puts a sprite's middle on a spot of the map, on whole pixels so that it stays sharp. Another `size` is for a moment only. */
	put(ctx: CanvasRenderingContext2D, sprite: HTMLCanvasElement, { x, y }: Point, size = 1): void {
		const r = this.#ratio;
		if (size !== 1) {
			ctx.setTransform(size, 0, 0, size, x * r, y * r);
			ctx.drawImage(sprite, -sprite.width / 2, -sprite.height / 2);
			ctx.setTransform(r, 0, 0, r, 0, 0);
			return;
		}
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.drawImage(
			sprite,
			Math.round(x * r - sprite.width / 2),
			Math.round(y * r - sprite.height / 2)
		);
		ctx.setTransform(r, 0, 0, r, 0, 0);
	}

	beacon(id: string, px: number, look: Look, waiting: boolean): HTMLCanvasElement {
		const p = this.#palette;
		const halo = haloOf(id);
		const [fill, line] = {
			rest: [p.halo, p.haloLine],
			hover: [p.haloHover, p.haloHoverLine],
			chosen: [p.accent, p.accent],
			off: [p.haloOff, p.haloOffLine]
		}[look];
		return this.#sprite(`b ${halo.lobes} ${px} ${look} ${waiting}`, px + 12, px + 12, (ctx) => {
			if (px < MARKS.small) {
				ctx.beginPath();
				ctx.arc(0, 0, px / 2 + 1.5, 0, 7);
				ctx.fillStyle = p.paper;
				ctx.fill();
				ctx.beginPath();
				ctx.arc(0, 0, px / 2 - 0.75, 0, 7);
				ctx.fillStyle = { rest: p.dot, hover: p.dot, chosen: p.accent, off: p.paper }[look];
				ctx.fill();
				ctx.strokeStyle = look === 'chosen' ? p.accent : p.dot;
				ctx.lineWidth = 1.5;
				if (waiting) ctx.setLineDash([2, 2.4]);
				ctx.stroke();
				return;
			}
			const path = new Path2D(haloPath(halo, (px / 2) * haloShare(0)));
			ctx.fillStyle = fill;
			ctx.fill(path);
			ctx.strokeStyle = waiting ? p.text : line;
			ctx.lineWidth = waiting ? 1.5 : 1;
			if (waiting) ctx.setLineDash([4, 3.5]);
			ctx.stroke(path);
			ctx.setLineDash([]);
			if (look === 'off') ctx.globalAlpha = 0.6;
			ctx.shadowColor = p.shadow;
			ctx.shadowBlur = 2.5 * this.#ratio;
			ctx.shadowOffsetY = this.#ratio;
			const size = Math.round(px * this.#ratio);
			const corner = Math.round((px + 12) * this.#ratio - size) / 2;
			ctx.setTransform(1, 0, 0, 1, 0, 0);
			beaconModel.draw(
				ctx,
				Math.round(corner),
				Math.round(corner),
				size,
				0,
				{ name: '', below: '' },
				this.#ratio
			);
		});
	}

	/** A checkpoint's cross of tape; only its outline while its spot is planned but not measured. */
	cross(px: number, measured: boolean, chosen: boolean, waiting: boolean): HTMLCanvasElement {
		const p = this.#palette;
		const key = `c ${px} ${measured} ${chosen} ${waiting}`;
		return this.#sprite(key, px + 12, px + 12, (ctx) => {
			const [arm, wide] = [px / 2, px * 0.27];
			const h = wide / 2;
			ctx.rotate(Math.PI / 4);
			const path = new Path2D(
				`M${-h} ${-arm}H${h}V${-h}H${arm}V${h}H${h}V${arm}H${-h}V${h}H${-arm}V${-h}H${-h}Z`
			);
			ctx.lineJoin = 'miter';
			ctx.strokeStyle = p.paper;
			ctx.lineWidth = 5;
			ctx.stroke(path);
			if (chosen) {
				ctx.strokeStyle = p.accent;
				ctx.lineWidth = 6;
				ctx.stroke(path);
			}
			ctx.fillStyle = measured ? p.tape : p.paper;
			ctx.fill(path);
			ctx.strokeStyle = p.tapeEdge;
			ctx.lineWidth = 1.25;
			if (waiting) ctx.setLineDash([2.5, 2]);
			ctx.stroke(path);
			if (measured) return;
			ctx.setLineDash([]);
			ctx.clip(path);
			ctx.strokeStyle = p.tape;
			ctx.lineWidth = 3.5;
			ctx.stroke(path);
		});
	}

	/** The round picture of someone, or how many more there are. */
	face(who: FaceLook | number): HTMLCanvasElement {
		const p = this.#palette;
		const count = typeof who === 'number';
		const key = count ? `f +${who}` : `f ${who.id} ${who.initials} ${who.picture?.src ?? ''}`;
		return this.#sprite(key, FACE + 6, FACE + 6, (ctx) => {
			const r = FACE / 2;
			ctx.beginPath();
			ctx.arc(0, 0, r + 1.5, 0, 7);
			ctx.fillStyle = p.paper;
			ctx.fill();
			ctx.beginPath();
			ctx.arc(0, 0, r, 0, 7);
			ctx.fillStyle = count ? p.dot : who.colour;
			ctx.fill();
			if (!count && who.picture) {
				ctx.clip();
				ctx.drawImage(who.picture, -r, -r, 2 * r, 2 * r);
				return;
			}
			ctx.fillStyle = count ? p.paper : p.onFace;
			ctx.font = this.#font(700, 9);
			ctx.textAlign = 'center';
			ctx.textBaseline = 'alphabetic';
			ctx.fillText(count ? `+${who}` : who.initials, 0, 9 * 0.3555);
		});
	}

	warning(): HTMLCanvasElement {
		const p = this.#palette;
		return this.#sprite('w', 20, 20, (ctx) => {
			const path = new Path2D('M0 -6L6.5 5.5H-6.5Z');
			ctx.strokeStyle = p.paper;
			ctx.lineWidth = 5;
			ctx.stroke(path);
			ctx.strokeStyle = ctx.fillStyle = p.warning;
			ctx.lineWidth = 2;
			ctx.stroke(path);
			ctx.fill(path);
			ctx.strokeStyle = ctx.fillStyle = p.paper;
			ctx.lineWidth = 1.6;
			ctx.stroke(new Path2D('M0 -2.4V1'));
			ctx.fill(new Path2D('M-1 3.6a1 1 0 1 0 2 0a1 1 0 1 0 -2 0'));
		});
	}

	#font = (weight: number, size: number, family = this.#palette.font) =>
		`${weight} ${size}px ${family}`;

	width(text: string, weight: number, size: number, family?: string): number {
		const key = `${weight} ${size} ${family} ${text}`;
		let width = this.#widths.get(key);
		if (width === undefined) {
			this.#ruler.font = this.#font(weight, size, family);
			width = this.#ruler.measureText(text).width;
			this.#widths.set(key, width);
		}
		return width;
	}

	/** How wide a beacon's code is with the tag it is on. */
	tagWidth = (code: string) => this.width(code, 700, TAG.size, this.#palette.mono) + 10;

	/** The code of a beacon's case, on a tag as in the phone app. */
	tag(code: string, chosen: boolean): HTMLCanvasElement {
		const p = this.#palette;
		const width = this.tagWidth(code);
		return this.#sprite(`k ${chosen} ${code}`, width + 4, TAG.height + 4, (ctx) => {
			ctx.beginPath();
			ctx.roundRect(-width / 2 + 0.5, -TAG.height / 2 + 0.5, width - 1, TAG.height - 1, 5);
			ctx.fillStyle = chosen ? p.accent : p.tag;
			ctx.fill();
			ctx.strokeStyle = chosen ? p.accent : p.haloLine;
			ctx.lineWidth = 0.75;
			ctx.stroke();
			ctx.font = this.#font(700, TAG.size, p.mono);
			ctx.textAlign = 'center';
			ctx.textBaseline = 'alphabetic';
			ctx.fillStyle = chosen ? p.onAccent : p.text;
			ctx.fillText(code, 0, TAG.size * 0.35);
		});
	}

	text(text: string, { colour, ground, weight, size }: TextStyle): HTMLCanvasElement {
		const key = `t ${weight} ${size} ${colour} ${text}`;
		const known = this.#made.get(key);
		if (known) return known;
		return this.#sprite(key, this.width(text, weight, size) + 6, size * 1.5 + 4, (ctx) => {
			ctx.font = this.#font(weight, size);
			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';
			ctx.strokeStyle = ground;
			ctx.lineWidth = 4;
			ctx.strokeText(text, 0, 0);
			ctx.fillStyle = colour;
			ctx.fillText(text, 0, 0);
		});
	}
}
