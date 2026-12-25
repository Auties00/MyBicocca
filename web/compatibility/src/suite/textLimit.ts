// The app's own limit on the text size it takes from iOS (app.html), and what a setting must do to its text.

/** At most this many times the normal size: 320 pixels hold no more. textLimit.test.ts reads app.html's. */
export const TEXT_LIMIT = 2;
/** The app's 1rem at the normal text size, in CSS px. */
export const NORMAL = 16;
/** How far the drawn letters may be from the growth asked: widths are rounded to parts of a pixel. */
export const TOLERANCE = 0.05;

/** The middle one of how much each text drawn on one line both times grew, or undefined without any. */
export function widthGrowth(before: Record<string, number>, after: Record<string, number>): number | undefined {
	const grown = Object.keys(before)
		.filter((words) => before[words] > 0 && after[words] > 0)
		.map((words) => after[words] / before[words])
		.sort((a, b) => a - b);
	return grown.length ? grown[Math.floor(grown.length / 2)] : undefined;
}

/**
 * What is wrong with text that must end at the app's limit: its 1rem is not at the limit, or the
 * letters did not grow from where they were (`from`, the 1rem before) to it. Text at the limit already
 * stays there.
 */
export function shortOfLimit(from: number, to: number, grown: number | undefined): string | undefined {
	const limit = TEXT_LIMIT * NORMAL;
	if (Math.abs(to - limit) > 0.5) return `1rem is ${to} px, not the app's limit of ${limit} px (${from} px before)`;
	if (grown === undefined) return 'no text of the page takes one line both times, to measure its letters';
	const wanted = limit / from;
	if (Math.abs(grown / wanted - 1) > TOLERANCE) return `its letters are drawn ${grown.toFixed(3)} times as large, ${wanted.toFixed(3)} expected (1rem ${from} px to ${to} px)`;
	return undefined;
}
