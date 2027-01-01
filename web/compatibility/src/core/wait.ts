// Waiting with a limit: a device that hangs must not hold the suite.
import { setTimeout as delay } from 'node:timers/promises';
import { TimedOut } from './errors.ts';

/**
 * Runs `work` for at most `ms` and rejects with a TimedOut that says what took too long, or with the signal's reason
 * when that ends it first. `work` gets a signal that ends with either: what listens to it stops, what cannot goes on
 * unheard, and its late rejection is ignored. It is called inside, so that one that throws at once rejects too.
 */
export async function within<T>(ms: number, what: string, work: (signal: AbortSignal) => T | Promise<T>, signal?: AbortSignal): Promise<T> {
	signal?.throwIfAborted();
	const over = new AbortController();
	const { promise: ended, reject } = Promise.withResolvers<never>();
	// Rejected before the work hears of it: its own words for being stopped never take the place of these.
	const end = (reason: unknown) => {
		reject(reason);
		over.abort(reason);
	};
	const timer = setTimeout(() => end(new TimedOut(what, ms)), ms);
	const stopped = () => end(signal?.reason);
	signal?.addEventListener('abort', stopped, { once: true });
	const running = (async () => work(over.signal))();
	try {
		return await Promise.race([running, ended]);
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener('abort', stopped);
	}
}

export interface PollOptions {
	/** What is waited for, as the TimedOut names it. */
	what: string;
	limit: number;
	/** Between one answer and the next question. */
	every?: number;
	signal?: AbortSignal;
}

/**
 * Asks again and again, one question at a time, until the answer is not undefined. At the limit the question open then
 * is cut off: for what may be dropped (a file, a port, a program). What is asked of a device or a session is `untilSeen`'s.
 */
export function poll<T>(ask: (signal: AbortSignal) => T | undefined | Promise<T | undefined>, { what, limit, every = 200, signal }: PollOptions): Promise<T> {
	return within(
		limit,
		what,
		async (over) => {
			for (;;) {
				const answer = await ask(over);
				if (answer !== undefined) return answer;
				await delay(every, undefined, { signal: over });
			}
		},
		signal
	);
}

export interface UntilSeenOptions {
	/** No new look begins after this many milliseconds; one begun is finished. */
	limit: number;
	/** Between the end of one look and the next. */
	every: number;
	/** The failure once the time is up, made then: it can say what was last seen. Thrown as it comes, its class kept. */
	late: () => Error | Promise<Error>;
	/** The pause; a device's own checks the scenario's lease after it. */
	sleep?: (ms: number) => Promise<unknown>;
}

/**
 * Looks at least once, and again until there is something to see. Unlike `poll`'s, a look is never cut off: for
 * everything asked of a device or a session, where a command given up would go on unheard while the next is sent.
 */
export async function untilSeen<T>(look: () => Promise<T | undefined>, { limit, every, late, sleep = delay }: UntilSeenOptions): Promise<T> {
	for (const end = Date.now() + limit; ; await sleep(every)) {
		const seen = await look();
		if (seen !== undefined) return seen;
		if (Date.now() > end) throw await late();
	}
}
