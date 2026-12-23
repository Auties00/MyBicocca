import type { KeepOffline } from './message.ts';

/** Runs `work` when the page has nothing better to do. */
function whenIdle(work: () => void): void {
	if ('requestIdleCallback' in window) requestIdleCallback(work, { timeout: 5000 });
	else setTimeout(work);
}

type Worker = Pick<ServiceWorker, 'state' | 'postMessage' | 'addEventListener'>;
type Registration = {
	readonly installing: Worker | null;
	readonly waiting: Worker | null;
	readonly active: Worker | null;
	addEventListener(type: 'updatefound', listener: () => void): void;
};

/**
 * Has the service worker fetch what the whole app needs offline: now, once a new version has
 * installed (the one waiting is asked, to have it all when it takes over), and until the worker says
 * it has everything, whenever the connection or the student comes back (browsers stop a worker
 * midway, and phones do so when the student leaves for another app).
 */
export function keepOffline(
	registration: Registration,
	version: string,
	idle: (work: () => void) => void = whenIdle
): void {
	/** The worker that said it has everything. */
	let complete: Worker | null = null;
	const ask = () =>
		idle(() => {
			const worker = registration.waiting ?? registration.active;
			if (!worker || worker === complete) return;
			const { port1, port2 } = new MessageChannel();
			port1.onmessage = ({ data }) => {
				if (data === true) complete = worker;
				port1.close();
			};
			const message: KeepOffline = {
				type: 'keep-offline',
				version,
				waiting: worker === registration.waiting
			};
			worker.postMessage(message, [port2]);
		});
	const follow = (worker: Worker | null) =>
		worker?.addEventListener('statechange', () => {
			if (worker.state === 'installed' || worker.state === 'activated') ask();
		});
	follow(registration.installing);
	registration.addEventListener('updatefound', () => follow(registration.installing));
	window.addEventListener('online', ask);
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'visible') ask();
	});
	ask();
}
