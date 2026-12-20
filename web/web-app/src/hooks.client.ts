// First: the language strategy must be defined before any message resolves a locale.
import '#lib/features/settings/languageStrategy.ts';
import '#lib/polyfills.ts';
import type { ClientInit, HandleClientError } from '@sveltejs/kit/hooks';
import { updated } from '$app/state';
import { installPreloadRecovery } from '#lib/data/preloadRecovery.ts';
import { session } from '#lib/data/session.svelte.ts';
import { installTelemetry, reportCaughtByKit } from '#lib/telemetry/install.ts';
import { installPressWhileTyping } from '#lib/ui/pressWhileTyping.ts';

/**
 * Starts reading the stored accounts (and loading the SDK for the active one) as the app boots. It
 * is not awaited: the layouts that need the session await it in their `load`, while the page's
 * code downloads alongside. Telemetry is wired first, so the app start it times includes this.
 */
export const init: ClientInit = async () => {
	installTelemetry();
	installPreloadRecovery({ isStale: () => updated.check() });
	installPressWhileTyping();
	void session.load();
	// Only browsers without popovers (Chrome before 114, Firefox before 125, Safari before 17) load
	// the polyfill (the check is its own), and the app renders once it is in place.
	if (!('popover' in HTMLElement.prototype && 'showPopover' in HTMLElement.prototype))
		await import('@oddbird/popover-polyfill');
};

/**
 * An error SvelteKit caught in a load or while rendering. One nothing expected (not an `error()`
 * the app threw, nor SvelteKit's own such as a 404) is reported by its class and stack, never its
 * message; all are then shown as SvelteKit's error page does.
 */
export const handleError: HandleClientError = (caught) => {
	if (caught.kind !== 'unknown') return;
	// Kit logs it only without this hook, and the page says no more than "500".
	console.error(caught.error);
	reportCaughtByKit(caught.error);
};
