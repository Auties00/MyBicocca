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

/** Asks again and again, one question at a time, until the answer is not undefined. */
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
