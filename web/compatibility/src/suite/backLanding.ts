// Where Back lands after a page that left by itself ("back to a page that was left at once", network.ts).
// The page and the address it leaves to each have an address of their own, so that where Back lands
// shows: on that very page, or past it on the address before it. Past it happens when the browser
// skips the entry (Chrome passes over one that navigated itself away before any person touched it)
// or when the next page took its place; the scenario waited on the address left to, which the blank
// page before it shared, for a change that could not come (android-35-foldable-chrome-1 and
// android-32-phone-webview-1, CI run 51774613083/51780356296).

/** On the page left; past it, on the address before it; or anywhere else. */
export type Landing = 'page' | 'passed' | 'elsewhere';

/** Where Back went: `at` the address it landed on, `left` the page left's own, `before` the one before it. */
export function landing(at: string, left: string, before: string): Landing {
	if (at === left) return 'page';
	return at === before ? 'passed' : 'elsewhere';
}

/** The report's note for a try that Back went past: what is seen, both causes it may have. */
export function passedNote(after: number, at: string): string {
	const { pathname, search } = new URL(at);
	return `Back went past the page that left itself ${after} ms after its start, to ${pathname}${search}: skipped by the browser, or replaced by the next page`;
}

/**
 * The scenario's end once its tries are over without two that went back to the page: one is enough to
 * pass; none fails, saying what each try did.
 */
export function noneWentBack(tries: readonly { after: number; landing: Landing }[]): string | undefined {
	if (tries.some((t) => t.landing === 'page')) return undefined;
	const what = tries.map((t) => `${t.after} ms: ${t.landing === 'passed' ? 'went past it' : 'landed elsewhere'}`);
	return `No try went back to the page left: ${what.join('; ')}`;
}
