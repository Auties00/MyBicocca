/**
 * The small things kept of an account in `localStorage`, for the library's and the canteen's page to
 * load as they will be: gone as the account signs out.
 */
const TRACES = ['library-bookings', 'library-last', 'mensa-place'] as const;

export type LocalTrace = (typeof TRACES)[number];

export const traceKey = (trace: LocalTrace, accountId: string) => `mybicocca:${trace}:${accountId}`;

/** Those of every account but `kept`'s: for accounts whose ids can't be listed any more. */
export function forgetAllLocalTraces(kept: ReadonlySet<string>): void {
	try {
		const prefixes = TRACES.map((trace) => traceKey(trace, ''));
		for (let index = localStorage.length - 1; index >= 0; index--) {
			const key = localStorage.key(index);
			const prefix = key === null ? undefined : prefixes.find((start) => key.startsWith(start));
			if (key !== null && prefix !== undefined && !kept.has(key.slice(prefix.length)))
				localStorage.removeItem(key);
		}
	} catch {
		// Without storage there is nothing to forget.
	}
}

export function forgetLocalTraces(accountId: string): void {
	try {
		for (const trace of TRACES) localStorage.removeItem(traceKey(trace, accountId));
	} catch {
		// Without storage there is nothing to forget.
	}
}
