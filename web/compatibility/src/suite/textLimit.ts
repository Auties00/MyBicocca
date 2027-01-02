// The app's own limit on the text size it takes from iOS, or gives a page fitted to a narrow screen
// (app.html), and what a setting must do to its text.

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

/** A page's text at one setting. */
export interface Text {
	/** 1rem, in CSS px. */
	root: number;
	/** How wide each text on one line is drawn, in the screen's px (page `lineWidths`). */
	widths: Record<string, number>;
	/** The middle height of its lines, in the screen's px (page `textSize`). */
	high: number;
	/** The screen's px in a CSS px, before the page is zoomed (devicePixelRatio) and as it is. */
	ratio: number;
	scale: number;
	/** The window's width, in CSS px. */
	wide: number;
	/** The zoom (screen px in a CSS px) read just before and just after `high`, where known. */
	zooms?: [number, number];
}

/** Whether nothing of a page's text changed at all from one text size to the other: not its 1rem, its letters, its lines or its window. */
export function untouched(before: Text, after: Text): boolean {
	const same = (a: number, b: number) => Math.abs(a / b - 1) < 0.005;
	const grown = widthGrowth(before.widths, after.widths);
	return after.root === before.root && grown !== undefined && same(grown, 1) && same(after.high, before.high) && same(after.ratio, before.ratio) && same(after.scale, before.scale) && after.wide === before.wide;
}

/** Whether every reading is there and all are the same, to half a percent. */
export function unchanged(values: readonly (number | null)[]): boolean {
	const read = values.filter((v) => v !== null);
	return read.length > 0 && read.length === values.length && Math.max(...read) - Math.min(...read) < 0.005 * Math.max(...read);
}

/** How wide the app lays out a page that would be narrower, for the browser to fit it to the screen. */
const FITTED = 320;
/**
 * How much less a page may be zoomed than before and still be the same 320 px page, fitted anew: Firefox
 * draws it on a phone 300 CSS px wide either fitted or not yet, 300/320 apart, so the same text measured
 * 164.7 and then 153.8 screen px (Android 10, text 200 % then 260 %, CI run 52091081027; the other way
 * round in 51976516744). Never further than to 288 px (see below).
 */
const REFITTED = 288 / FITTED;

/**
 * What is wrong with an Android page whose text a larger setting did not make larger on the screen. It
 * may stay so only at the app's limit, exactly, by its 1rem and by its letters, no smaller than it was (in
 * the page's own px, the page fitted anew allowed for: REFITTED), on a page fitted to its screen; and the setting must be there: Firefox makes the CSS px larger with the
 * text, by `least` times at least here, or the text stayed because nothing was set.
 * The letters are compared in the page's own px: Firefox zooms a page out to a quarter at most, so text
 * asked to be 400% leaves one a little wider than its screen, larger than before by as much.
 */
export function notHeldAtLimit(before: Text, after: Text, least: number): string | undefined {
	if (after.ratio < before.ratio * least) return `the setting did not reach the page: ${after.ratio} screen px in a CSS px, ${before.ratio} before`;
	// Not to the px: one that cannot be zoomed out as far shows 288 of its 320.
	if (Math.abs(after.wide - FITTED) > 35) return `the page is ${after.wide} px wide, not one of ${FITTED} px fitted to its screen`;
	const grown = widthGrowth(before.widths, after.widths);
	const wrong = shortOfLimit(before.root, after.root, grown && (grown * before.scale) / after.scale);
	if (wrong) return wrong;
	// Smaller on the screen only as the page is zoomed less, as far as fitting it anew explains: in the
	// page's own px its lines are as high as before.
	const inPage = (t: Text) => t.high / t.scale;
	const zoomed = after.scale / before.scale;
	if (after.high < before.high * 0.98 && (zoomed < REFITTED || inPage(after) < inPage(before) * 0.98))
		return (
			`its lines are ${after.high.toFixed(1)} screen px high, less than the ${before.high.toFixed(1)} before ` +
			`(${inPage(after).toFixed(1)} and ${inPage(before).toFixed(1)} CSS px; the page zoomed ${zoomed.toFixed(3)} times as much)`
		);
	return undefined;
}

/**
 * A size read between two reads of the page's zoom, read again while the zoom moved (Firefox may fit the
 * page anew in between: then the size and the zoom belong to different states), `tries` times at most.
 * Returns the size with the zoom as read before and after it, the last try's if it never held still.
 */
export async function steadyRead<T>(size: () => Promise<T>, zoom: () => Promise<number>, tries = 3): Promise<{ size: T; zooms: [number, number] }> {
	for (let n = 1; ; n++) {
		const first = await zoom();
		const value = await size();
		const then = await zoom();
		if (Math.abs(then - first) <= 0.001 * first || n >= tries) return { size: value, zooms: [first, then] };
	}
}

/** The page's calls one measure of its text takes (areas/text.ts `grows`). */
export interface TextReads {
	/** The middle height of its lines, in the screen's px. */
	high: () => Promise<number>;
	/** The screen's px in a CSS px as the page is zoomed now. */
	zoom: () => Promise<number>;
	/** The screen's px in a CSS px before zoom, and the window's width in CSS px. */
	window: () => Promise<{ ratio: number; wide: number }>;
	root: () => Promise<number>;
	widths: () => Promise<Record<string, number>>;
}

/** One measure of the page's text, all of it between two reads of the zoom that agree (steadyRead), at that zoom. */
export async function measureText(reads: TextReads): Promise<Text> {
	const { size: read, zooms } = await steadyRead(
		async () => ({ high: await reads.high(), ...(await reads.window()), root: await reads.root(), widths: await reads.widths() }),
		reads.zoom
	);
	// The rule's zoom is the one read around all of it, not a later one.
	return { ...read, scale: zooms[1], zooms };
}
