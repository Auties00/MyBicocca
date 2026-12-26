/**
 * The two small things kept of an account in `localStorage`, for the library page to load in the shape
 * it will have: gone as the account signs out.
 */
const TRACES = ['library-bookings', 'library-last'] as const;

export type LocalTrace = (typeof TRACES)[number];

export const traceKey = (trace: LocalTrace, accountId: string) => `mybicocca:${trace}:${accountId}`;

export function forgetLocalTraces(accountId: string): void {
	try {
		for (const trace of TRACES) localStorage.removeItem(traceKey(trace, accountId));
	} catch {
		// Without storage there is nothing to forget.
	}
}
