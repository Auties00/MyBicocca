import { TELEMETRY_PATH, type TelemetryBatch } from '@mybicocca/relay/protocol';
import { appVersion } from '#lib/features/settings/about.ts';
import { Telemetry } from './telemetry.ts';
import { usageData } from './usageData.svelte.ts';

/** The screen telemetry reports errors and vitals against, kept up to date by `install.ts`. */
export const currentScreen: { name: string | undefined } = { name: undefined };

/**
 * Posts `batch` to the relay. A beacon survives the page closing; where the browser refuses it
 * (too big, or no beacons at all), a keepalive fetch tries instead. Sent as text, a type beacons
 * may always carry.
 */
function send(batch: TelemetryBatch): void {
	const body = JSON.stringify(batch);
	if (typeof navigator !== 'undefined' && navigator.sendBeacon?.(TELEMETRY_PATH, body)) return;
	void fetch(TELEMETRY_PATH, {
		method: 'POST',
		body,
		keepalive: true,
		credentials: 'omit',
		headers: { 'content-type': 'text/plain' }
	}).catch(() => {
		// Lost; telemetry never retries.
	});
}

/**
 * The app's telemetry. On unless the user turns usage data off, and never in the demo build, whose
 * fixtures stand in for real use.
 */
export const telemetry = new Telemetry({
	enabled: () => !__DEMO__ && usageData.enabled,
	id: () => usageData.id,
	app: appVersion,
	send,
	screen: () => currentScreen.name,
	now: () => performance.now(),
	schedule: (run, ms) => setTimeout(run, ms)
});

export { usageData } from './usageData.svelte.ts';
export { supportCode } from './diagnosticId.ts';
export type { Span } from './telemetry.ts';
export type * from './catalog.ts';
