// The layout shift a page may have, measured by web-vitals in the page.
import { setTimeout as delay } from 'node:timers/promises';
import type { Device } from '../devices/device.ts';
import type { Site } from '../site/contract.ts';
import { skip } from './context.ts';
import { until } from './steps.ts';

/** The most layout shift a page may have. */
const MOST_SHIFT = 0.1;

/** A shift this soon after a font file, in ms, is said to be: on a slow machine it may be the text drawn anew. */
const FONT_SHIFT = 300;

const noShifts = (d: Device) => `${d.info.browser} ${d.info.browserVersion} reports no layout shifts`;
/** By the device's `info`: every scenario has a lease of its own, and all pass the same one on. */
const asked = new WeakMap<Device['info'], boolean>();

/**
 * Skips where the browser reports no layout shifts, before a window is set and a page opened for them:
 * on an iPad each took a minute to say so. Asked once per device, on the suite's own empty page.
 */
export async function needsLayoutShifts(d: Device, site: Site) {
	let reports = asked.get(d.info);
	if (reports === undefined) {
		await d.open(site.url('demo', '__ci/blank'));
		reports = (await d.call('layoutShift', [{}])).supported;
		asked.set(d.info, reports);
	}
	if (!reports) skip(noShifts(d));
}

/**
 * Fails when the page's layout shifted more than MOST_SHIFT since `since` (ms since the document
 * started; 0: its whole life) or since the last `layoutShiftReset`; skips where the browser reports no
 * layout shifts. Waits a moment first: late fonts and pictures move things after the content shows.
 */
export async function layoutShift(d: Device, where: string, since?: number) {
	await delay(1500);
	const options = since === undefined ? {} : { since };
	// The first call starts the measure; web-vitals reports once it has seen the first paint.
	const shift = await until(
		() => d.call('layoutShift', [options]),
		(s) => !s.supported || s.measured,
		`${where}: web-vitals to measure the layout shifts`,
		10_000,
		250
	);
	if (!shift.supported) skip(noShifts(d));
	const font = shift.font !== null && shift.font <= FONT_SHIFT ? `, ${shift.font} ms after a font file came` : '';
	if (shift.value > MOST_SHIFT)
		throw Error(
			`${where}: layout shift ${shift.value.toFixed(3)} > ${MOST_SHIFT} (${shift.shifts} shifts, most by ${shift.largest ?? 'an unnamed element'} at ${shift.at} ms${font})`
		);
	return shift.value;
}
