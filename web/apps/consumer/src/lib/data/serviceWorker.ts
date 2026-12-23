import { dev } from '$app/env';
import { resolve } from '$app/paths';

/**
 * Registers the service worker (offline start, cached code) once the first page has settled: a
 * couple of seconds in, when the main thread is idle. Registered at `load`, as SvelteKit would, its
 * download of the app's files would compete with the first page's own code and data.
 */
export function registerServiceWorker(): void {
	if (dev || !('serviceWorker' in navigator)) return;
	/*
	 * A classic worker: the build gives it as one script with no import or export. Registered as a
	 * module, Chrome 91 keeps it after a restart without ever starting it again for a page: active,
	 * and no page controlled, so nothing opens offline (a browser restarted on the same profile,
	 * locally and on CI run 51100995406).
	 */
	const register = () =>
		void navigator.serviceWorker.register(`${resolve('')}service-worker.js`).catch(() => undefined);
	setTimeout(() => {
		if ('requestIdleCallback' in window) requestIdleCallback(register, { timeout: 5000 });
		else register();
	}, 2000);
}
