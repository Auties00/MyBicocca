// What safaridriver does not answer though it was done, and how the suite still knows whether it was.
// Measured on Safari 27.3.1, macOS 26.7.5 (rented Mac, 24 Dec 2026):
// - Back and Forward to the app's own history entries (pushState) move the page at once, yet the
//   command waits for a page load that never comes and fails "timeout" at the session's page-load limit
//   (60 s), every other command waiting behind it. Safari's own Cmd+[ sent as keys never reaches Safari,
//   and the page's address cannot be read while the command waits. Under a page-load limit of its own,
//   the command fails after that limit and the page is already where it went.
// - A press that navigates to another document may fail "unknown error" while the page did navigate.
// Either way the step counts as done only when the page is somewhere else afterwards: otherwise it fails.

/** What of a WebDriver session this needs. */
export interface HistorySession {
	getUrl(): Promise<string>;
	getTimeouts(): Promise<{ pageLoad?: number }>;
	setTimeout(timeouts: { pageLoad: number }): Promise<unknown>;
	back(): Promise<unknown>;
	forward(): Promise<unknown>;
}

/** How long Back or Forward is given before the page's address decides. */
export const HISTORY_WAIT = 5000;
/** How long the page may take to be elsewhere, once the command has given up. */
export const ARRIVAL_WAIT = 30_000;

const timedOut = (error: unknown) => /\btimeout\b/i.test(String(error));
/** safaridriver's word for a press it did not finish: "unknown error". */
export const unanswered = (error: unknown) => /unknown error/i.test(String(error));

/** Where the page went from `from` within `ms`, or undefined if it stayed. */
export async function movedFrom(url: () => Promise<string>, from: string, ms: number, every = 150): Promise<string | undefined> {
	const end = Date.now() + ms;
	for (;;) {
		const now = await url().catch(() => from);
		if (now !== from) return now;
		if (Date.now() >= end) return undefined;
		await new Promise((resolve) => setTimeout(resolve, every));
	}
}

/**
 * Safari's Back or Forward: under a page-load limit of its own, then the page's address says whether
 * it moved. The session's own limit is put back. Returns a note when the driver did not answer.
 */
export async function safariHistory(s: HistorySession, way: 'back' | 'forward', wait = HISTORY_WAIT, arrival = ARRIVAL_WAIT): Promise<string | undefined> {
	const from = await s.getUrl();
	const { pageLoad } = await s.getTimeouts();
	await s.setTimeout({ pageLoad: wait });
	try {
		await (way === 'back' ? s.back() : s.forward());
		return undefined;
	} catch (error) {
		if (!timedOut(error)) throw error;
		const to = await movedFrom(() => s.getUrl(), from, arrival);
		const Way = way === 'back' ? 'Back' : 'Forward';
		if (to === undefined) throw Error(`${Way} did not move the page: it is still at ${from} (safaridriver: ${String(error).split('\n')[0]})`);
		return `${Way}: safaridriver did not answer within ${wait} ms; the page went from ${from} to ${to}`;
	} finally {
		await s.setTimeout({ pageLoad: pageLoad ?? 300_000 });
	}
}
