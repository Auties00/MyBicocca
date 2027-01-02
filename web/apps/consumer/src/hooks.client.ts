// First: the language strategy must be defined before any message resolves a locale.
import '#lib/features/settings/languageStrategy.ts';
import '#lib/polyfills.ts';
import type { ClientInit, HandleClientError } from '@sveltejs/kit/hooks';
import { version } from '$app/env';
import { updated } from '$app/state';
import { reloadIfCutShort } from '#lib/data/cutShort.svelte.ts';
import { failedCode, installPreloadRecovery, isCodeLoadError } from '#lib/data/preloadRecovery.ts';
import { session } from '#lib/data/session.svelte.ts';
import { sweepHandoffs } from '#lib/features/auth/moodleHandoffStore.ts';
import { inSignInDocument, installSignInDocument } from '#lib/features/auth/signInDocument.ts';
import { installTelemetry, reportCaughtByKit } from '#lib/telemetry/install.ts';
import { installEmptyRowsOnPaper } from '#lib/ui/emptyRowsOnPaper.ts';
import { installOpenerTracking } from '#lib/ui/opener.ts';
import { installPressWhileTyping } from '#lib/ui/pressWhileTyping.ts';
import { m } from '#lib/paraglide/messages.js';

/**
 * Starts reading the stored accounts (and loading the SDK for the active one) as the app boots. It
 * is not awaited: the layouts that need the session await it in their `load`, while the page's
 * code downloads alongside. Telemetry is wired first, so the app start it times includes this.
 */
export const init: ClientInit = async () => {
	installSignInDocument();
	installTelemetry();
	reloadIfCutShort();
	installPreloadRecovery({ isStale: () => updated.check(), version });
	installPressWhileTyping();
	installOpenerTracking();
	installEmptyRowsOnPaper();
	/* Never where the E-Learning sign-in runs: a third party's script is there too. */
	if (!inSignInDocument()) void session.load();
	/* What an E-Learning sign-in left and nobody took (expired, or of a state no longer known). */
	void sweepHandoffs(Date.now());
	// Browsers without them load the polyfills (each check mirrors the polyfill's own), and the app
	// renders once they are in place: popovers before Chrome 114, Firefox 125 and Safari 17; inert
	// before Chrome 102, Firefox 112 and Safari 15.5, where only the polyfill keeps it out of focus.
	const polyfills: Promise<unknown>[] = [];
	if (!('popover' in HTMLElement.prototype && 'showPopover' in HTMLElement.prototype))
		polyfills.push(import('@oddbird/popover-polyfill'));
	if (!('inert' in HTMLElement.prototype)) polyfills.push(import('wicg-inert'));
	await Promise.all(polyfills);
};

/**
 * An error SvelteKit caught in a load or while rendering. One nothing expected (not an `error()`
 * the app threw, nor SvelteKit's own such as a 404) is reported by its class and stack, never its
 * message; all are then shown by the error page (routes/+error.svelte).
 *
 * A page whose code did not arrive (a train's tunnel, a flaky network, a preload cut short by
 * leaving the page) is no fault of the app: it is neither logged nor reported, and the error page
 * offers to load it again. SvelteKit asks here for its hover and tap preloads too, which fail quietly.
 */
export const handleError: HandleClientError = (caught) => {
	if (caught.kind !== 'unknown') return;
	if (isCodeLoadError(caught.error))
		return {
			message: m.common_error_network(),
			codeNotLoaded: true,
			failedCode: failedCode(caught.error)
		};
	// Kit logs it only without this hook, and the page says no more than "500".
	console.error(caught.error);
	reportCaughtByKit(caught.error);
};
