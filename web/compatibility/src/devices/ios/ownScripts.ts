// Safari runs scripts of its own in the page, and what they throw reaches the page's `error` listeners as
// "Script error." without a source, like any error of another origin. Safari's console has the words.
// Two are known (rented Mac, 26 December 2026):
// - iOS 17.5: a page that comes back from the back/forward cache is read a second time, and the reader's
//   `SchemaDataExtractorJS` is declared twice. 36 of 36 returns, half of them with no script of the suite's
//   for 1.5 s; the page has no part in it.
// - iOS 26.5: as the page is shared (Add to Home Screen), SharingLinkExtractor.js looks for a frame.

/** The console's two lines, word for word: any other is the page's to answer for. */
const OWN: readonly { text: string; url: string; name: string }[] = [
	{
		text: "SyntaxError: Can't create duplicate variable: 'SchemaDataExtractorJS'",
		url: '',
		name: "Safari's own page reader (SchemaDataExtractorJS, declared twice)"
	},
	{
		text: "TypeError: null is not an object (evaluating 'this.viewportDominantIFrameElement().contentWindow')",
		url: 'safari://SharingLinkExtractor.js',
		name: "Safari's own safari://SharingLinkExtractor.js"
	}
];

/** How far the console's line and the page's report of it may lie apart. */
const APART = 1000;

/** A line of one of Safari's own scripts, and when it was written (`Date.now()`). */
export interface OwnLine {
	name: string;
	at: number;
}

/** Those of Safari's console entries, as Appium gives them, that are one of the two known lines. */
export function ownLines(entries: readonly { message?: unknown; timestamp?: unknown }[]): OwnLine[] {
	return entries.flatMap((entry) => {
		let said: { level?: unknown; text?: unknown; url?: unknown; timestamp?: unknown } | null;
		try {
			said = JSON.parse(String(entry.message)) as typeof said;
		} catch {
			return [];
		}
		if (!said) return [];
		const own = said.level === 'error' && OWN.find((o) => o.text === said.text && o.url === (said.url ?? ''));
		// WebKit's own time is in seconds; Appium's is when the line reached it.
		const at = typeof said.timestamp === 'number' ? said.timestamp * 1000 : Number(entry.timestamp);
		return own && Number.isFinite(at) ? [{ name: own.name, at }] : [];
	});
}

/** For each error the line nearest to it within a second, one line for one error; `lines` loses those. */
export function takeOwn(errors: readonly { at: number }[], lines: OwnLine[]): (string | undefined)[] {
	return errors.map(({ at }) => {
		let best = -1;
		lines.forEach((line, i) => {
			const apart = Math.abs(line.at - at);
			if (apart <= APART && (best < 0 || apart < Math.abs(lines[best].at - at))) best = i;
		});
		return best < 0 ? undefined : lines.splice(best, 1)[0].name;
	});
}
