// The window sizes desktops are given, and the names of pictures taken at them.
import type { Device } from '../devices/device.ts';
import { skip } from './context.ts';
import { until } from './steps.ts';

export type Box = readonly [width: number, height: number];
export const PHONE: Box = [390, 844];
export const LANDSCAPE: Box = [844, 390];
const TABLET: Box = [820, 1180];
/** A tablet as a real window can show it: a screen is rarely 1180 tall. */
export const SHORT_TABLET: Box = [820, 900];
export const DESKTOP: Box = [1280, 800];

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

/** Gives the page's viewport a size and waits until the page lays out at it. */
export async function resize(d: Device, box: Box, devicePixelRatio?: number) {
	if (!d.window) skip(`${d.info.browser} on ${d.info.system} has no window to size`);
	await d.window.resize(box[0], box[1], devicePixelRatio);
	if (!d.window.emulated) return;
	await until(() => d.call('viewport', [], { again: true }), (v) => v.innerWidth === box[0], `the page to be ${box[0]} wide`, 10_000);
}


/** The route's picture name: `grades-1280x800.png` (publish compares them by this name). */
export const pictureName = (route: string, size: Box) => route.replace(/[^\w.-]+/g, '_') + '-' + size.join('x') + '.png';
