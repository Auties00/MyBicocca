/** The share of the window the month's agenda takes when open, as on Android. */
const SHARE = 0.79;

/**
 * The open agenda's height, in px: its share of the window, and never up under the top bar, which
 * would cover its handle where the window is low or the bar has a safe area above it.
 */
export function openHeight(window: number, above: number, under: number): number {
	return Math.max(0, Math.min(Math.round(window * SHARE), Math.floor(window - above - under)));
}

/** The least the folded agenda takes, in px. */
const LEAST = 160;
/** What stays free under the day's date, and under a line after it. */
const GAP = 8;
const LINE_GAP = 4;
/**
 * The least between a text and the floating button beside it. A last letter's ink goes at most 1.4 px
 * past its measured end (a "y"), in every date and browser measured: they never touch.
 */
const BESIDE = 2;

/** A line of the sheet, in px: its text's end from the window's start, its foot from the sheet's top. */
export interface Line {
	end: number;
	bottom: number;
}

/** The floating button's icon: where it starts, and how far its top is from the sheet's foot. */
export interface Button {
	start: number;
	up: number;
}

const fitsBeside = (line: Line, button: Button) => line.end + BESIDE <= button.start;

/**
 * The folded agenda's height, in px: the room the month leaves, and always enough for the whole date
 * over what covers the sheet's foot (the tab bar). A date too long to stand beside the floating button
 * stands above it.
 */
export function foldedHeight(room: number, covered: number, date?: Line, button?: Button): number {
	let height = Math.max(LEAST, room);
	if (!date) return height;
	height = Math.max(height, Math.ceil(date.bottom + GAP + covered));
	if (button && !fitsBeside(date, button))
		height = Math.max(height, Math.ceil(date.bottom + GAP + button.up));
	return height;
}

/**
 * How many of the lines after the date the folded agenda shows: those that stand whole, up to the first
 * that what covers its foot or the button would cut.
 */
export function wholeLines(
	height: number,
	covered: number,
	lines: readonly Line[],
	button?: Button
): number {
	const cut = lines.findIndex(
		(line) =>
			line.bottom + LINE_GAP > height - covered ||
			(button && line.bottom > height - button.up && !fitsBeside(line, button))
	);
	return cut < 0 ? lines.length : cut;
}
