// The layout shift a page may have, measured by web-vitals in the page.
import { setTimeout as delay } from 'node:timers/promises';
import type { Device } from '../devices/device.ts';
import { skip } from './context.ts';
import { until } from './steps.ts';

/** The most layout shift a page may have. */
const MOST_SHIFT = 0.1;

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
	if (!shift.supported) skip(`${d.info.browser} ${d.info.browserVersion} reports no layout shifts`);
	if (shift.value > MOST_SHIFT)
		throw Error(
			`${where}: layout shift ${shift.value.toFixed(3)} > ${MOST_SHIFT} (${shift.shifts} shifts, most by ${shift.largest ?? 'an unnamed element'} at ${shift.at} ms)`
		);
	return shift.value;
}
