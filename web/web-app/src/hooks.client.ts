// First: the language strategy must be defined before any message resolves a locale.
import '#lib/features/settings/languageStrategy.ts';
// Older mobile Safari and Android system images lack the collection helpers used at startup.
import 'core-js/modules/es.array.to-sorted.js';
import 'core-js/modules/es.array.to-reversed.js';
import 'core-js/modules/es.map.group-by.js';
import 'core-js/modules/es.array.at.js';
import 'core-js/modules/es.string.at-alternative.js';
import 'core-js/modules/es.array.find-last.js';
import 'core-js/modules/es.array.find-last-index.js';
import '@oddbird/popover-polyfill';
import type { ClientInit, HandleClientError } from '@sveltejs/kit/hooks';
import { updated } from '$app/state';
import { installPreloadRecovery } from '#lib/data/preloadRecovery.ts';
import { session } from '#lib/data/session.svelte.ts';
import { installTelemetry, reportCaughtByKit } from '#lib/telemetry/install.ts';

/**
 * Starts reading the stored accounts (and loading the SDK for the active one) as the app boots. It
 * is not awaited: the layouts that need the session await it in their `load`, while the page's
 * code downloads alongside. Telemetry is wired first, so the app start it times includes this.
 */
export const init: ClientInit = () => {
	installTelemetry();
	installPreloadRecovery({ isStale: () => updated.check() });
	void session.load();
};

/**
 * An error SvelteKit caught in a load or while rendering. One nothing expected (not an `error()`
 * the app threw, nor SvelteKit's own such as a 404) is reported by its class and stack, never its
 * message; all are then shown as SvelteKit's error page does.
 */
export const handleError: HandleClientError = (caught) => {
	if (caught.kind === 'unknown') reportCaughtByKit(caught.error);
};
