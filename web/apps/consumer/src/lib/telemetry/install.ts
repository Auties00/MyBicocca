import { whileUsageDataOff } from './consent.svelte.ts';
import { currentScreen, telemetry } from './index.ts';
import { reportSettle } from './loads.ts';
import { ScreenContent } from './screenContent.ts';
import { reportUncaught } from './uncaught.ts';
import { startVitals } from './vitals.ts';

/** The telemetry clock: `performance.now`, whose origin is the page starting. */
const clock = (): number => performance.now();

/** Times each screen's content; the root layout tells it about navigations. */
export const screenContent = new ScreenContent(telemetry, clock);

/** The query cache's `onSettle`: data loads, screen content, the app's first calendar data. */
export const onQuerySettle = reportSettle(telemetry, screenContent, clock);

let installed = false;

/**
 * Wires telemetry to the page, once, as the app boots: the app start is timed from the page's own
 * start, what waits is sent as the page is hidden or closed, errors nothing caught are reported,
 * and the Web Vitals are measured if usage data is on. Turning usage data off drops what waits.
 */
export function installTelemetry(): void {
	if (installed || typeof window === 'undefined') return;
	installed = true;
	telemetry.begin('app_start', {}, 0);

	// First, so the vitals reported as the page hides go out with the flush that follows.
	if (telemetry.enabled) startVitals((name, value) => telemetry.vital(name, value));

	const flush = () => telemetry.flush();
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'hidden') flush();
	});
	window.addEventListener('pagehide', flush);

	window.addEventListener('error', (event) => reportUncaught(telemetry, event.error));
	window.addEventListener('unhandledrejection', (event) => reportUncaught(telemetry, event.reason));

	whileUsageDataOff(() => {
		telemetry.clear();
		screenContent.reset();
	});
}

/** Reports an unexpected error SvelteKit caught while navigating or rendering. */
export function reportCaughtByKit(error: unknown): void {
	reportUncaught(telemetry, error);
}

export { currentScreen };
