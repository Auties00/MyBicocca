// Safari runs scripts of its own in the page, and what they throw reaches the page's `error` listeners as
// "Script error." without a source, like any error of another origin. Safari's console has the words.
// Three are known (rented Mac, 26 December 2026):
// - iOS 17.5: a page that comes back from the back/forward cache is read a second time, and the reader's
//   `SchemaDataExtractorJS` is declared twice. 36 of 36 returns, half of them with no script of the suite's
//   for 1.5 s; the page has no part in it.
// - iOS 26.5: as the page is shared (Add to Home Screen), SharingLinkExtractor.js looks for a frame.
// - iOS 15.5: that a ResizeObserver answers a frame late. Safari says so itself, as every browser, and the
//   page lets it pass by its words (page/errorLog.ts), but there it hears "Script error." instead
//   (/settings/security on an iPad with the text spaced out). This line counts only below iOS 17, where the
//   page is given its words, and only for errors that are no loop (LOOP), however many lines Safari writes.
// Firefox for iOS has one as well (162.1, iOS 26.5, another Mac, 29 December 2026): as a text field gets the
// focus, its LoginsHelper.js looks whether the form is one to sign in with, and throws where the field is
// alone in it (the search, a new discussion's subject, CoffeecApp's codes).

/** The console's lines, word for word: any other is the page's to answer for. `from`: the function that threw. */
const OWN: readonly { text: string | RegExp; url: string | RegExp; from?: string; name: string; late?: true }[] = [
	{
		text: "SyntaxError: Can't create duplicate variable: 'SchemaDataExtractorJS'",
		url: '',
		name: "Safari's own page reader (SchemaDataExtractorJS, declared twice)"
	},
	{
		text: "TypeError: null is not an object (evaluating 'this.viewportDominantIFrameElement().contentWindow')",
		url: 'safari://SharingLinkExtractor.js',
		name: "Safari's own safari://SharingLinkExtractor.js"
	},
	{
		text: 'ResizeObserver loop completed with undelivered notifications.',
		url: '',
		name: 'Safari itself: a ResizeObserver answered a frame late',
		late: true
	},
	{
		// The name is the minifier's.
		text: /^TypeError: undefined is not an object \(evaluating '\w+\.test'\)$/,
		url: /^user-script:\d+$/,
		from: 'elementAttrsMatchRegex',
		name: "Firefox's own LoginsHelper.js (elementAttrsMatchRegex)"
	}
];

/** Whether a line's words, or its place, are those of a known one. */
const same = (known: string | RegExp, said: unknown) => (typeof known === 'string' ? known === said : known.test(String(said)));

/** How far the console's line and the page's report of it may lie apart. */
const APART = 1000;

/** So many late answers within a second are a loop, and the page's own, as where it hears the words (page/errorLog.ts). */
const LOOP = 20;

/** A line of one of Safari's own scripts, and when it was written (`Date.now()`). */
export interface OwnLine {
	name: string;
	at: number;
	/** A ResizeObserver's late answer: no name for the errors of a loop. */
	late?: true;
}

/** An entry of the browser's console, as Appium gives it. */
interface ConsoleEntry {
	message?: unknown;
	timestamp?: unknown;
}

/** What an entry says, the function that threw, and when it was written (`Date.now()`). */
function read(entry: ConsoleEntry) {
	let said: { level?: unknown; text?: unknown; url?: unknown; timestamp?: unknown; stackTrace?: { callFrames?: { functionName?: unknown }[] } } | null;
	try {
		said = JSON.parse(String(entry.message)) as typeof said;
	} catch {
		return undefined;
	}
	if (!said) return undefined;
	// WebKit's own time is in seconds; Appium's is when the line reached it.
	const at = typeof said.timestamp === 'number' ? said.timestamp * 1000 : Number(entry.timestamp);
	return { said, from: said.stackTrace?.callFrames?.[0]?.functionName, at };
}

/** How far around an error the console's errors are told with it, and how many. */
const TOLD = { within: 5000, most: 3 };

/** The console's errors nearest to a page error that none of the known lines names, for its message. */
export function saidAbout(error: { at: number }, entries: readonly ConsoleEntry[]): string {
	const near = entries
		.flatMap((entry) => read(entry) ?? [])
		.filter(({ said, at }) => said.level === 'error' && Math.abs(at - error.at) <= TOLD.within)
		.sort((a, b) => Math.abs(a.at - error.at) - Math.abs(b.at - error.at))
		.slice(0, TOLD.most)
		.map(({ said, from, at }) => `${Math.round(at - error.at)} ms: ${String(said.text).slice(0, 300)} (${String(said.url || 'no address').slice(0, 200)}${from ? `, ${String(from)}` : ''})`);
	return near.length ? `the browser's console about then: ${near.join('; ')}` : `the browser's console says no error within ${TOLD.within / 1000} s of it (${entries.length} lines)`;
}

/** Those of the browser's console entries, as Appium gives them, that are one of the known lines of this iOS. */
export function ownLines(entries: readonly ConsoleEntry[], major: number): OwnLine[] {
	return entries.flatMap((entry) => {
		const line = read(entry);
		if (!line) return [];
		const { said, from, at } = line;
		const own = said.level === 'error' && OWN.find((o) => same(o.text, said.text) && same(o.url, said.url ?? '') && (!o.from || o.from === from) && (!o.late || major < 17));
		return own && Number.isFinite(at) ? [{ name: own.name, at, ...(own.late && { late: own.late }) }] : [];
	});
}

/** Whether the error is one of a loop: `LOOP` of `all` or more within some second it lies in. */
const loops = (at: number, all: readonly { at: number }[]) =>
	all.some((first) => first.at <= at && at - first.at < 1000 && all.filter((e) => e.at >= first.at && e.at - first.at < 1000).length >= LOOP);

/**
 * For each error the line nearest to it within a second, one line for one error; `lines` loses those. `all`
 * are the scenario's errors where only some are asked about, for what is a loop.
 */
export function takeOwn(errors: readonly { at: number }[], lines: OwnLine[], all = errors): (string | undefined)[] {
	return errors.map(({ at }) => {
		const loop = loops(at, all);
		let best = -1;
		lines.forEach((line, i) => {
			const apart = Math.abs(line.at - at);
			if (apart <= APART && !(loop && line.late) && (best < 0 || apart < Math.abs(lines[best].at - at))) best = i;
		});
		return best < 0 ? undefined : lines.splice(best, 1)[0].name;
	});
}
