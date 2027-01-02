import type { QueryKey, QuerySettle } from '#lib/data/queryCache.ts';
import type { Outcome } from './catalog.ts';
import type { ScreenContent } from './screenContent.ts';
import type { Telemetry } from './telemetry.ts';

/** The catalog's pattern for a query's feature. */
const FEATURE = /^[a-z][A-Za-z0-9_.]{0,59}$/;

/**
 * A query key's feature part (`esse3.transcript.getBookingsByMatId`, `calendar`), the only part
 * telemetry may name: the others hold the account's id and the query's parameters.
 */
export function featureOf(key: QueryKey): string | undefined {
	const feature = key[3];
	return typeof feature === 'string' && FEATURE.test(feature) ? feature : undefined;
}

/**
 * What the query cache's `onSettle` does for telemetry: each load from the cache or the network
 * is a `data_load` (a failed one a handled error too), the first data a new screen's page gets
 * ends its `screen_content`, and the first calendar data ends `app_start` and `first_content`.
 * Data found in memory only counts for the screen. `now` is the telemetry's clock.
 */
export function reportSettle(
	telemetry: Telemetry,
	screens: ScreenContent,
	now: () => number
): (key: QueryKey, settle: QuerySettle) => void {
	return (key, { source, ms, error, observed }) => {
		if (!telemetry.enabled) return;
		const outcome: Outcome = error?.kind ?? 'ok';
		const feature = featureOf(key);
		if (source !== 'memory') {
			if (feature !== undefined) {
				telemetry.start('data_load', { feature, source }, now() - ms).stop(outcome);
			}
			if (error !== undefined) telemetry.handled(error);
		}
		if (observed) screens.settled(source, outcome);
		if (feature?.startsWith('calendar') === true) {
			telemetry.finish('app_start', outcome, { source });
			telemetry.finish('first_content', outcome);
		}
	};
}

/**
 * Ends `app_start` at the app's first screen unless that screen waits for calendar data: the
 * login pages are the content of a signed-out start, and any other page (a link opened from
 * elsewhere) was not a start towards the calendar at all.
 */
export function firstScreen(telemetry: Telemetry, screen: string): void {
	if (screen === 'calendar' || !telemetry.isOpen('app_start')) return;
	const signedOut = screen === 'login' || screen === 'login_career';
	telemetry.finish('app_start', signedOut ? 'ok' : 'cancelled');
}
