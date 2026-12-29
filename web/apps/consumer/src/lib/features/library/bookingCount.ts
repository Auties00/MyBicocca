import { traceKey } from '#lib/data/localTraces.ts';

const storageKey = (accountId: string) => traceKey('library-bookings', accountId);

/**
 * How many bookings the account had last time, so the page loads in the shape it will have;
 * undefined on a first visit.
 */
export function expectedBookings(accountId: string): number | undefined {
	try {
		const stored = localStorage.getItem(storageKey(accountId));
		const count = Number(stored);
		return stored !== null && Number.isInteger(count) && count >= 0
			? Math.min(count, 6)
			: undefined;
	} catch {
		return undefined;
	}
}

export function rememberBookings(accountId: string, count: number): void {
	try {
		localStorage.setItem(storageKey(accountId), String(count));
	} catch {
		// Without storage every visit loads like the first.
	}
}
