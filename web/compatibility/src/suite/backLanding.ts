// Where Back lands after a page left at once ("back to a page that was left at once", network.ts).
// The page and the address it leaves to each have an address of their own, so that where Back lands
// shows: on that very page, or past it on the address before it. Past it happens when the browser
// skips the entry (it passes over one that was left before any person touched it)
// or when the next page took its place; the scenario waited on the address left to, which the blank
// page before it shared, for a change that could not come (android-35-foldable-chrome-1 and
// android-32-phone-webview-1, CI run 51774613083/51780356296).
//
// Entries nobody touched are no student's: Back passed over every one of them on six Android targets,
// and went on into the pages of earlier scenarios, or out of the browser. So the tries that count are
// pressed: the link to the page and the one away from it.

/** On the page left; past it, on the address before it; or anywhere else. */
export type Landing = 'page' | 'passed' | 'elsewhere';

/** Where Back went: `at` the address it landed on, `left` the page left's own, `before` the one before it. */
export function landing(at: string, left: string, before: string): Landing {
	if (at === left) return 'page';
	return at === before ? 'passed' : 'elsewhere';
}

/** One page left: by itself so many ms after its start, or by a press so many ms after it came. */
export interface Left {
	by: 'itself' | 'press';
	after: number;
}

export const leftHow = ({ by, after }: Left) => (by === 'press' ? `left by a press after ${after} ms` : `that left itself after ${after} ms`);

/** The report's note for a try that Back went past: what is seen, both causes it may have. */
export function passedNote(left: Left, at: string): string {
	const { pathname, search } = new URL(at);
	return `Back went past the page ${leftHow(left)}, to ${pathname}${search}: skipped by the browser, or replaced by the next page`;
}

/**
 * The scenario's end once its tries are over without two pressed ones that went back to the page: one is
 * enough to pass; none fails, saying what each try did. A page that left itself never stands in for one.
 */
export function noneWentBack(tries: readonly (Left & { landing: Landing })[]): string | undefined {
	if (tries.some((t) => t.by === 'press' && t.landing === 'page')) return undefined;
	const did = { page: 'went back to it', passed: 'went past it', elsewhere: 'landed elsewhere' };
	return `No try went back to a page left by a press: ${tries.map((t) => `${leftHow(t)}: ${did[t.landing]}`).join('; ')}`;
}
