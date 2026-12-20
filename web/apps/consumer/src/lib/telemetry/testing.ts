import type { TelemetryEntry } from '@mybicocca/relay/protocol';
import { Telemetry } from './telemetry.ts';

/**
 * A {@link Telemetry} for tests, on and on a clock the test moves, and what it sent: `entries()`
 * flushes and returns everything recorded so far.
 */
export function recordingTelemetry(options: { enabled?: () => boolean; screen?: string } = {}) {
	let time = 0;
	const sent: TelemetryEntry[] = [];
	const telemetry = new Telemetry({
		enabled: options.enabled ?? (() => true),
		id: () => 'ABCDE12345',
		app: 'test',
		send: (batch) => void sent.push(...batch.entries),
		screen: () => options.screen,
		now: () => time
	});
	return {
		telemetry,
		now: () => time,
		advance: (ms: number) => void (time += ms),
		entries: () => {
			telemetry.flush();
			return sent;
		}
	};
}
