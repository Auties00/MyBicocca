import { inView, onLeave, StorageNotAnswering } from './idb.ts';

/** How long a lock is waited for. */
export const LOCK_WAIT_MS = 8_000;
/** And for renewing a token, a few requests long: then it goes on `without` the lock, at worst renewed twice. */
export const RENEWAL_WAIT = { waitMs: 60_000, without: true };

/** Whether what runs still has its lock: not once the page was left, nor where it started `without`. */
export type Holds = () => boolean;

const flights = new Map<string, Promise<unknown>>();

/**
 * Runs `run` for `name` once at a time: callers in this tab share the run in flight, and other
 * tabs wait for it (Web Locks), so two tabs never log in or burn Moodle's six-minute autologin
 * window at once. A run must re-read the vault first: another tab may have renewed meanwhile.
 */
export function singleFlight<T>(
	name: string,
	run: (holds: Holds) => Promise<T>,
	wait = RENEWAL_WAIT
): Promise<T> {
	const existing = flights.get(name);
	if (existing !== undefined) return existing as Promise<T>;
	const flight = withLock(name, run, wait).finally(() => flights.delete(name));
	flights.set(name, flight);
	return flight;
}

/**
 * Runs `run` holding the Web Lock `name`, across this browser's tabs. A lock not had after `waitMs`
 * fails as storage that gives no answer does, and `run` never starts; or it starts `without` the lock.
 *
 * A page that is left lets go of it: WebKit before branch 7622 keeps the locks of a page in its
 * back/forward cache, and every later page would wait for them. Shown again, the page asks again for one
 * it was waiting for, and what ran under one goes on without it: its writes are of an earlier visit
 * (idb.ts), which refuses them. One left between the lock's being given and its hearing of it does keep
 * it there: so nothing may wait for a lock without a limit, and a start asks for none it can do without.
 */
export async function withLock<T>(
	name: string,
	run: (holds: Holds) => Promise<T>,
	{ waitMs = LOCK_WAIT_MS, without = false }: { waitMs?: number; without?: boolean } = {}
): Promise<T> {
	if (typeof navigator === 'undefined' || navigator.locks === undefined) return run(() => true);
	for (;;) {
		await inView();
		const wait = new AbortController();
		let running: Promise<T> | undefined;
		let late = false;
		let gone = false;
		let letGo!: () => void;
		const left = new Promise<void>((resolve) => (letGo = resolve));
		const stop = onLeave(() => {
			gone = true;
			letGo();
			if (!running) wait.abort();
		});
		const timer = setTimeout(() => {
			late = true;
			wait.abort();
		}, waitMs);
		try {
			await navigator.locks.request(`mybicocca:${name}`, { signal: wait.signal }, () => {
				clearTimeout(timer);
				running = run(() => !gone);
				return Promise.race([running.catch(() => undefined), left]);
			});
		} catch (error) {
			if (late && without) return run(() => false);
			if (late) throw new StorageNotAnswering();
			if (!wait.signal.aborted) throw error;
		} finally {
			clearTimeout(timer);
			stop();
		}
		if (running) return running;
	}
}
