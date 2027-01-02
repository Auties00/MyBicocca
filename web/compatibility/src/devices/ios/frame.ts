// One screenshot of the simulator, upright: decoded once, however often it is looked at.
import { decode, decodeTurned, encode, pngSize, type Picture } from '../picture/picture.ts';
import { timed } from './timing.ts';

export class Frame {
	/** Its size upright, in pixels. */
	readonly size: { width: number; height: number };
	/** Its pixels per point. */
	readonly scale: number;
	readonly #taken: Buffer;
	readonly #turned: boolean;
	#picture: Promise<Picture> | undefined;

	/**
	 * simctl keeps the portrait sensor's pixels when the simulator is turned to landscape: those are turned a quarter
	 * counter-clockwise. A picture already as wide as the window is left alone.
	 */
	constructor(taken: Buffer, landscape: boolean, scale: number) {
		const { width, height } = pngSize(taken);
		this.#taken = taken;
		this.#turned = landscape && width <= height;
		this.size = this.#turned ? { width: height, height: width } : { width, height };
		this.scale = scale;
	}

	picture(): Promise<Picture> {
		return (this.#picture ??= timed('decode', () => (this.#turned ? decodeTurned : decode)(this.#taken)));
	}

	/** As PNG: the simulator's own, unless it was turned. */
	async png(): Promise<Buffer> {
		if (!this.#turned) return this.#taken;
		const picture = await this.picture();
		return timed('decode', () => encode(picture));
	}
}
