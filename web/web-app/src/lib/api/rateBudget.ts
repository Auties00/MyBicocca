/** A new window's reset lies at least this much after the one it replaces. */
const NEW_WINDOW_MS = 2_000;
/** Waited past the reset, for the difference between this clock and the server's. */
const RESET_MARGIN_MS = 250;

/**
 * What is left of a server's request quota, as its answers tell it. Esse3 counts the requests of
 * a credential over a fixed window (60 in 60 s) and says in every answer how many are left and
 * in how many seconds the count starts again; past the quota it answers 429 until then. Reading
 * the two headers lets the transport hold requests back before that happens.
 */
export class RateBudget {
	readonly #now: () => number;
	#remaining: number | undefined;
	#resetAt = 0;

	constructor(now: () => number = () => Date.now()) {
		this.#now = now;
	}

	/** How many requests may still leave in this window; unbounded while the server hasn't said. */
	get remaining(): number {
		if (this.#remaining === undefined || this.#now() >= this.#resetAt) return Infinity;
		return this.#remaining;
	}

	/** How long until the window ends, in milliseconds; 0 when it has, or none is known. */
	get resetIn(): number {
		if (this.#remaining === undefined) return 0;
		const left = this.#resetAt - this.#now();
		return left > 0 ? left + RESET_MARGIN_MS : 0;
	}

	/** Reads what an answer says of the quota; answers that say nothing change nothing. */
	note(headers: Headers): void {
		const remaining = count(headers.get('xratelimitremaining'));
		const seconds = count(headers.get('xratelimitreset'));
		if (remaining === undefined || seconds === undefined) return;
		const now = this.#now();
		const resetAt = now + seconds * 1000;
		const sameWindow =
			this.#remaining !== undefined &&
			now < this.#resetAt &&
			resetAt < this.#resetAt + NEW_WINDOW_MS;
		/* Answers arrive out of order: within a window the lowest count is the latest. */
		this.#remaining = sameWindow ? Math.min(this.#remaining ?? remaining, remaining) : remaining;
		this.#resetAt = sameWindow ? Math.min(this.#resetAt, resetAt) : resetAt;
	}
}

function count(value: string | null): number | undefined {
	if (value === null || value.trim() === '') return undefined;
	const number = Number(value);
	return Number.isFinite(number) && number >= 0 ? number : undefined;
}
