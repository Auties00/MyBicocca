import { CaseRenderer, labelPlace } from './gl.ts';
import { drawLabel, legible, SHEET } from './label.ts';
import { loadMesh, type Mesh } from './mesh.ts';
import { fit, frontScale, rotation, UPRIGHT } from './pose.ts';

/** What is printed on a case: its name, and the building and floor below it. */
export interface Print {
	name: string;
	below: string;
}

const FONT = "'Lab Roboto', Roboto, sans-serif";
/** Upright cases are drawn this much larger first, so that small ones come out smooth. */
const FINER = 3;
const TEXTURE = { width: 512, height: 592 };
const KEPT_TEXTURES = 24;

/**
 * The 3D beacon every list, map and detail draws from. One WebGL context renders all of them; what
 * stands upright is rendered once per size and only gets its label drawn on.
 */
class BeaconModel {
	/** `drawn` stands in, without 3D, where there is no WebGL 2. */
	kind = $state<'loading' | 'solid' | 'drawn'>('loading');
	/** Counts up when pictures made before are out of date. */
	version = $state(0);

	#asked = false;
	#mesh: Mesh | null = null;
	#renderer: CaseRenderer | null = null;
	#canvas: HTMLCanvasElement | null = null;
	readonly #upright = new Map<number, HTMLCanvasElement>();
	readonly #textures = new Map<string, HTMLCanvasElement>();

	/** Fetches the mesh the first time something wants to show a beacon. */
	load(): void {
		if (this.#asked) return;
		this.#asked = true;
		void Promise.all([
			loadMesh(),
			// Text on a canvas doesn't wait for its font.
			document.fonts.load(`700 20px ${FONT}`)
		]).then(
			([mesh]) => {
				this.#mesh = mesh;
				this.#start();
			},
			() => (this.kind = 'drawn')
		);
	}

	#start(): void {
		try {
			this.#renderer = new CaseRenderer(this.#mesh!, (this.#canvas ??= this.#screen()));
			this.kind = 'solid';
		} catch {
			this.#renderer = null;
			this.kind = 'drawn';
		}
		this.#renew();
	}

	/** The one canvas with a WebGL context, which the browser may take away and give back. */
	#screen(): HTMLCanvasElement {
		const canvas = document.createElement('canvas');
		canvas.addEventListener('webglcontextlost', (event) => {
			event.preventDefault();
			this.#renderer = null;
			this.kind = 'drawn';
			this.#renew();
		});
		canvas.addEventListener('webglcontextrestored', () => this.#start());
		return canvas;
	}

	#renew(): void {
		this.#upright.clear();
		this.version++;
	}

	/**
	 * Draws a beacon in a square of `size` canvas pixels at `x`, `y`, turned `t` of the way from upright
	 * to three quarters. `scale` is how many canvas pixels a CSS pixel has.
	 */
	draw(
		ctx: CanvasRenderingContext2D,
		x: number,
		y: number,
		size: number,
		t: number,
		{ name, below }: Print,
		scale: number
	): void {
		if (this.kind === 'loading' || size < 1) return;
		const opacity = legible(size / scale);
		if (this.#renderer && t > 0) {
			const texture = opacity > 0 ? this.#texture({ name, below }) : null;
			this.#renderer.draw(size, t, texture, opacity);
			ctx.drawImage(this.#renderer.canvas, 0, 0, size, size, x, y, size, size);
			return;
		}
		ctx.drawImage(this.#blank(size), x, y, size, size);
		if (opacity <= 0) return;
		const { width, height } = this.#labelBox(size);
		ctx.save();
		ctx.globalAlpha *= opacity;
		ctx.translate(x + (size - width) / 2, y + (size - height) / 2);
		ctx.scale(width / SHEET.width, height / SHEET.height);
		drawLabel(ctx, FONT, name, below);
		ctx.restore();
	}

	/** An upright case without its label. */
	#blank(size: number): HTMLCanvasElement {
		const known = this.#upright.get(size);
		if (known) return known;
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = size;
		const ctx = canvas.getContext('2d')!;
		ctx.imageSmoothingQuality = 'high';
		if (this.#renderer) {
			const fine = Math.min(size * FINER, 1024);
			this.#renderer.draw(fine, 0, null, 0);
			ctx.drawImage(this.#renderer.canvas, 0, 0, fine, fine, 0, 0, size, size);
		} else drawCase(ctx, size);
		this.#upright.set(size, canvas);
		return canvas;
	}

	/** Where the label is on an upright case. */
	#labelBox(size: number): { width: number; height: number } {
		if (!this.#mesh) return { width: size * 0.33, height: size * 0.38 };
		const { x, y, z } = labelPlace(this.#mesh);
		const px = 2 * fit(rotation(UPRIGHT), size).pxPerMm * frontScale(z);
		return { width: x * px, height: y * px };
	}

	#texture({ name, below }: Print): HTMLCanvasElement {
		const key = `${name}\n${below}`;
		const known = this.#textures.get(key);
		if (known) return known;
		const canvas = document.createElement('canvas');
		Object.assign(canvas, TEXTURE);
		const ctx = canvas.getContext('2d')!;
		ctx.scale(TEXTURE.width / SHEET.width, TEXTURE.height / SHEET.height);
		drawLabel(ctx, FONT, name, below);
		if (this.#textures.size >= KEPT_TEXTURES)
			this.#textures.delete(this.#textures.keys().next().value!);
		this.#textures.set(key, canvas);
		return canvas;
	}
}

/** The case as flat shapes, for browsers without WebGL 2. */
function drawCase(ctx: CanvasRenderingContext2D, size: number): void {
	const [h, w] = [size * 0.88, size * 0.88 * (32 / 74.63)];
	const shade = ctx.createLinearGradient((size - w) / 2, 0, (size + w) / 2, 0);
	shade.addColorStop(0, '#c9c5c3');
	shade.addColorStop(0.2, '#efedec');
	shade.addColorStop(1, '#dcd8d6');
	ctx.fillStyle = shade;
	ctx.beginPath();
	ctx.roundRect((size - w) / 2, (size - h * 0.8) / 2, w, h * 0.8, w * 0.12);
	ctx.roundRect((size - w * 0.56) / 2, (size - h) / 2, w * 0.56, h, w * 0.28);
	ctx.fill();
	ctx.fillStyle = '#5b484c';
	for (const y of [0.075, 0.925]) {
		ctx.beginPath();
		ctx.arc(size / 2, (size - h) / 2 + h * y, w * 0.08, 0, 7);
		ctx.fill();
	}
}

export const beaconModel = new BeaconModel();
