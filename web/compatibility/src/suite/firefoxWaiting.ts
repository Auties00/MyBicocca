import type { Target } from '../config/schema.ts';

/**
 * Firefox drops a waiting service worker when it is ended (Mozilla bug 1426401) and installs the same
 * version anew at its next start, where it waits again: the old worker stays in charge after the next
 * start, though the page itself, from the network, is the new version. A missing feature of the
 * browser, which the app cannot make up for today: the update scenarios hold it as a known limit, but only where it is exactly
 * that. Firefox for Android, the app closed by ending the browser, the page opened again of the new
 * version, the old version still in charge, the new one waiting, installed again since the app opened.
 */
export function firefoxKeptOld(seen: {
	target: Target;
	/** The app was closed by ending the browser (no tab of its own to close). */
	endedBrowser: boolean;
	version: string;
	before: string;
	/** The version the page opened again is. */
	page: string;
	/** The version of the worker in charge of it. */
	inCharge: string;
	/** The registration's workers, as `workerState` gives them (`installing:- waiting:installed active:activated`). */
	states: readonly string[];
	/** The worker noted an install since the app opened again. */
	installedAgain: boolean;
}): boolean {
	return (
		seen.target.kind === 'android' &&
		seen.target.browser === 'firefox' &&
		seen.endedBrowser &&
		seen.page === seen.version &&
		seen.inCharge === seen.before &&
		seen.states.some((state) => /\bwaiting:installed\b/.test(state) && /\bactive:activated\b/.test(state)) &&
		seen.installedAgain
	);
}
