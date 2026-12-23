import { dev, version } from '$app/env';
import { resolve } from '$app/paths';
import { keepOffline } from '#lib/offline/keepOffline.ts';

/**
 * Registers the service worker (offline start, cached code) once the first page has settled: a
 * couple of seconds in, when the main thread is idle. Registered at `load`, as SvelteKit would, its
 * download of the app's start would compete with the first page's own code and data. The files of
 * every other page follow, asked for once it is installed (`keepOffline`).
 */
export function registerServiceWorker(): void {
	if (dev || !('serviceWorker' in navigator)) return;
	/*
	 * A classic worker: the build gives it as one script with no import or export. Registered as a
	 * module, Chrome 91 keeps it after a restart without ever starting it again for a page: active,
	 * and no page controlled, so nothing opens offline (a browser restarted on the same profile,
	 * locally and on CI run 51100995406).
	 */
	const register = () => {
		const { serviceWorker } = navigator;
		serviceWorker.register(`${resolve('')}service-worker.js`).catch(() => undefined);
		// Not what `register` gives: with a worker already there, and the browser killed before, Edge took
		// three minutes to answer that, and the rest would be asked for only then.
		void serviceWorker.ready.then((registration) => keepOffline(registration, version));
	};
	setTimeout(() => {
		if ('requestIdleCallback' in window) requestIdleCallback(register, { timeout: 5000 });
		else register();
	}, 2000);
}
