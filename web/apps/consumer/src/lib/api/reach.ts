import { NetworkError } from './errors.ts';
import { deadline } from './signals.ts';

/** Longer than a slow phone's connection takes; without one the browser says so at once. */
const LIMIT_MS = 8_000;

let asking: Promise<boolean> | undefined;
let tell: (reached: boolean) => void = () => undefined;

/** Has `listener` told what every {@link reached} finds: `data/network.svelte.ts` shows it. */
export function onReach(listener: (reached: boolean) => void): void {
	tell = listener;
}

/**
 * Whether there is a connection. A browser that says it is offline may be wrong (Safari on iPadOS 15.5,
 * for minutes): this app's own server is asked then, with a request that costs nothing, and that neither
 * a cache nor the service worker answers.
 */
export function reached(): Promise<boolean> {
	if (typeof navigator === 'undefined' || navigator.onLine !== false) {
		tell(true);
		return Promise.resolve(true);
	}
	return (asking ??= ask().finally(() => (asking = undefined)));
}

async function ask(): Promise<boolean> {
	let answered = true;
	try {
		await fetch('/_app/version.json', {
			method: 'HEAD',
			cache: 'no-store',
			credentials: 'omit',
			signal: deadline(LIMIT_MS)
		});
	} catch {
		// The browser may have found the connection while this one hung: only trying tells then.
		answered = navigator.onLine !== false;
	}
	tell(answered);
	return answered;
}

/** The {@link NetworkError} for a request that `cause` ended: whether it was for want of a connection. */
export async function networkError(cause: TypeError): Promise<NetworkError> {
	return new NetworkError(cause.message, { cause, offline: !(await reached()) });
}
