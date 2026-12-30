// The names of pictures taken at the window sizes desktops are given (config/boxes.ts).
import { DESKTOP, LANDSCAPE, PHONE, SHORT_TABLET, TABLET, type Box } from '../config/boxes.ts';
import type { Device } from '../devices/device.ts';
import type { Viewport } from '../page/contract.ts';
import { noteInReport, skip } from './context.ts';
import { until } from './steps.ts';

export { DESKTOP, LANDSCAPE, PHONE, SHORT_TABLET, type Box };

/** Whether two boxes are the same size. */
export const sameBox = (a: Box | undefined, b: Box | undefined) => !!a && !!b && a[0] === b[0] && a[1] === b[1];

/** Whether a box fits what the device's windows can be. */
export function fits(d: Device, box: Box) {
	return !!d.window && box[0] >= d.window.min.width && box[1] >= d.window.min.height;
}

/**
 * The window sizes a desktop gives every page: a phone, both ways, a tablet and a desktop where sizes
 * are emulated; the tablet and desktop where they are real windows (Safari). Phones and tablets have
 * their screen configuration: one `undefined`, as they are.
 */
export function boxes(d: Device): (Box | undefined)[] {
	if (!d.window || d.info.platform !== 'desktop') return [undefined];
	const all = d.window.emulated ? [PHONE, LANDSCAPE, TABLET, DESKTOP] : [SHORT_TABLET, DESKTOP];
	const fit = all.filter((box) => fits(d, box));
	return fit.length ? fit : [undefined];
}

export const named = (box: Box | undefined) => (box ? `${box[0]}x${box[1]}` : 'its screen');

/**
 * Gives the page's viewport a size and waits until the page lays out at it. Gives the size it got: an
 * iPad's window stops at the system's own limits. The report says so, as the scenario's page was then
 * tested at a size nobody asked for.
 */
export async function resize(d: Device, box: Box, devicePixelRatio?: number): Promise<Box> {
	const got = await sizeGot(d, box, devicePixelRatio);
	const note = notGiven(box, got);
	if (note) noteInReport(note);
	return got;
}

/** A pixel apart is the same size. */
const close = (a: Box, b: Box) => Math.abs(a[0] - b[0]) <= 1 && Math.abs(a[1] - b[1]) <= 1;

/** What the report says of a size the system did not give. */
export const notGiven = (asked: Box, got: Box) => (close(asked, got) ? undefined : `Not given by the system: ${named(asked)}, so tested at ${named(got)}`);

/**
 * Whether a page `innerWidth` wide is as wide as asked. A window is whole pixels of the screen, so at 125% none
 * is 393 CSS pixels wide (491.25 of the screen's): Chrome gives 492, 393.6 to the page and 394 by `innerWidth`,
 * which is rounded (Windows Server 2025, CI run 51976516744). The whole pixels on either side are then as asked,
 * and nothing further off; at 1, 2 or 3 pixels to one it is the width asked alone.
 */
export function isWide(asked: number, { innerWidth, devicePixelRatio }: Pick<Viewport, 'innerWidth' | 'devicePixelRatio'>): boolean {
	const pixels = asked * devicePixelRatio;
	// A ratio is itself rounded: 390 at 1.100000023841858 are 429 pixels.
	const whole = Math.abs(pixels - Math.round(pixels)) < 0.01;
	return innerWidth === asked || (!whole && [Math.floor(pixels), Math.ceil(pixels)].some((n) => Math.round(n / devicePixelRatio) === innerWidth));
}

async function sizeGot(d: Device, box: Box, devicePixelRatio?: number): Promise<Box> {
	if (!d.window) skip(`${d.info.browser} on ${d.info.system} has no window to size`);
	const { width, height } = await d.window.resize(box[0], box[1], devicePixelRatio);
	if (!d.window.emulated) return [width, height];
	const page = await until(() => d.call('viewport', [], { again: true }), (v) => isWide(box[0], v), `the page to be ${box[0]} wide`, 10_000);
	if (page.innerWidth !== box[0]) console.log(`${named(box)} is no whole number of the screen's pixels at ${page.devicePixelRatio}: the page is ${page.innerWidth}x${page.innerHeight}, ${page.visual.width} wide unrounded`);
	return box;
}

/**
 * The sizes a scenario asks for one after the other, and those its page really got: each is judged once,
 * under its own name, and what was not given is told in the report, not passed for tested.
 */
export class SizesGot {
	readonly #got: Box[] = [];
	readonly #other: string[] = [];

	/** The size got, to judge the page at, or nothing where that size was judged already. */
	async next(d: Device, box: Box): Promise<Box | undefined> {
		const got = await sizeGot(d, box);
		const before = this.#got.some((b) => close(b, got));
		if (!close(got, box)) this.#other.push(`${named(box)} (${named(got)})`);
		if (before) return undefined;
		this.#got.push(got);
		return got;
	}

	/** What the report says of the sizes the system did not give. */
	get note(): string | undefined {
		return this.#other.length ? `Not given by the system, so not tested; the size it gave instead: ${this.#other.join(', ')}` : undefined;
	}
}

/** The route's picture name: `grades-1280x800.png` (publish compares them by this name). */
export const pictureName = (route: string, size: Box) => route.replace(/[^\w.-]+/g, '_') + '-' + size.join('x') + '.png';
