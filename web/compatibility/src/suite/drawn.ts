// Whether a picture of the page shows the page: where the document has text in view, a few of those
// lines must have something drawn in the picture, their pixels not all one colour. Judged by the
// picture itself, so that a browser that answers every question about the document and draws none of
// it fails: Safari 27.2 on GitHub's macOS 26 runner drew nearly nothing of the app, and its 91
// "picture" and 91 "paint" scenarios passed on blank pictures (first wave, 26 December 2026; page/drawn.ts).
import { setTimeout as delay } from 'node:timers/promises';
import { PNG } from 'pngjs';
import type { Device } from '../devices/device.ts';
import { allOneColour } from '../devices/picture/oneColour.ts';
import type { Viewport } from '../page/contract.ts';
import type { Covered, Fonts, LeftOut, TextBox } from '../page/drawn.ts';
import { asWide, pictured } from './pixels.ts';

/** A decoded picture: RGBA, four bytes a pixel, row after row. */
export interface Picture {
	width: number;
	height: number;
	data: Uint8Array;
}

/**
 * Where the page's visual viewport lies in a picture: its top left corner, the picture's pixels to a
 * CSS pixel, and the rows of the picture the page shows (a screen's bars cover the rest).
 */
export interface Placement {
	left: number;
	top: number;
	scale: number;
	shownTop: number;
	shownBottom: number;
}

/** A line looked at: where it lies in the picture, and what was found there. */
export interface Looked {
	text: string;
	box: { left: number; top: number; width: number; height: number };
	/** The colour most of the box has, as #rrggbb. */
	colour: string;
	/** Pixels of the box that differ clearly from that colour. */
	ink: number;
	/** Rows of the box with such a pixel: letters fill a good part of their line, an underline two rows of it. */
	rows: number;
	drawn: boolean;
	/** In the page's own part (`main`). */
	main?: boolean;
}

/** Lines looked at in one picture, at most. */
export const LINES = 8;
/** How far apart a channel must be from the box's own colour for a pixel to count as drawn on it. */
const INK_STEP = 40;
/** Looks before a picture with too little drawn fails, and the wait between them. */
export const LOOKS = 3;
const LOOK_MS = 700;
/**
 * Below this height (CSS px) a window may show none of the page's own text, only its bars and a picture:
 * the library's list at 360 by 300 with text at 200 % (its first line just under the view). Higher
 * windows showed a line of main on every page, even at 360 by 640 with text at 200 %.
 */
const LOW = 400;

/**
 * A viewport picture's placement: the visual viewport at the page's pixel ratio (Device.screenshot),
 * with a desktop's scroll bar beside it where the bar takes room of its own (pixels.ts `pictured`,
 * `asWide`); pinch zoom makes a CSS pixel that many pixels more.
 */
export function viewportPlacement(png: Buffer, view: Viewport, desktop: boolean): Placement {
	const { scale } = asWide(png, pictured(view, desktop), view.devicePixelRatio);
	return { left: 0, top: 0, scale: scale * view.visual.scale, shownTop: 0, shownBottom: png.readUInt32BE(20) };
}

/**
 * A screen picture's placement (the bars' pictures, a phone or tablet upright): the page spans the
 * screen's width but for what the device says is beside it, its top under the bars above it; only the
 * rows between the bars show it, for a box the page counts as in view can lie under a bar that slid over
 * it. Taken for as wide as the screen, a page 1504 px wide on an upright tablet of 1600 had its lines
 * looked for up to 90 px below where they were drawn (android-29-tablet-chrome-2, CI run 52878852159).
 */
export function screenPlacement(
	picture: { width: number; height: number },
	view: Viewport,
	bars: { top: number; bottom: number; left?: number; right?: number }
): Placement {
	const { left = 0, right = 0 } = bars;
	return { left, top: bars.top, scale: (picture.width - left - right) / view.visual.width, shownTop: bars.top, shownBottom: picture.height - bars.bottom };
}

export function decode(png: Buffer): Picture {
	const image = PNG.sync.read(png);
	return { width: image.width, height: image.height, data: image.data };
}

const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

/**
 * What a box of the picture holds: the colour most of it has (the mean of its most common colour,
 * taken in steps of 16 a channel) and how many of its pixels differ from that colour by more than
 * INK_STEP in a channel. A line of text drawn has its letters, anti-aliased or not, on its ground; a
 * line not drawn is all ground.
 */
export function inkIn(picture: Picture, box: { left: number; top: number; width: number; height: number }) {
	const x0 = Math.max(0, Math.floor(box.left)),
		y0 = Math.max(0, Math.floor(box.top));
	const x1 = Math.min(picture.width, Math.ceil(box.left + box.width)),
		y1 = Math.min(picture.height, Math.ceil(box.top + box.height));
	const counts = new Map<number, { n: number; r: number; g: number; b: number }>();
	for (let y = y0; y < y1; y++)
		for (let x = x0; x < x1; x++) {
			const i = (y * picture.width + x) * 4;
			const [r, g, b] = [picture.data[i], picture.data[i + 1], picture.data[i + 2]];
			const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
			const bucket = counts.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
			bucket.n++;
			bucket.r += r;
			bucket.g += g;
			bucket.b += b;
			counts.set(key, bucket);
		}
	let most = { n: 0, r: 0, g: 0, b: 0 };
	for (const bucket of counts.values()) if (bucket.n > most.n) most = bucket;
	const area = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
	if (!most.n) return { colour: '#000000', ink: 0, rows: 0, area };
	const [r, g, b] = [most.r / most.n, most.g / most.n, most.b / most.n];
	let ink = 0;
	let rows = 0;
	for (let y = y0; y < y1; y++) {
		const before = ink;
		for (let x = x0; x < x1; x++) {
			const i = (y * picture.width + x) * 4;
			if (Math.abs(picture.data[i] - r) > INK_STEP || Math.abs(picture.data[i + 1] - g) > INK_STEP || Math.abs(picture.data[i + 2] - b) > INK_STEP) ink++;
		}
		if (ink > before) rows++;
	}
	return { colour: hex(r, g, b), ink, rows, area };
}

/**
 * The least share of a line's rows its letters fill: an underline, a border or a strike through it alone fills
 * two or three rows of twenty, which no letters do. Of 3758 lines drawn on the paint pages of Chrome, Firefox,
 * Edge, Safari and an iPhone the lowest share was 0.48 (CI run 52737090976), of 164 in iOS's kept pictures 0.37
 * (CI run 52685429484).
 */
const LETTER_ROWS = 0.25;
/** How far inside the rows a picture shows a line must lie (px). */
const MARGIN = 2;
/**
 * The most lines of a picture of the page that may be blank, of the eight looked at. Of the paint pages pictured
 * with only the lines a picture must show (CI runs 52727235709 and 52737090976: 736 pages, on two iPhones, an iPad
 * and four desktops), one had 2 blank and none more; a page with more blank than that is not drawn.
 */
export const MOST_BLANK = 2;

/**
 * Judges a picture by the page's lines of text (page/drawn.ts `textBoxes`, the largest first): the
 * first LINES that lie wholly in the rows the picture shows of the page are looked at, and a line is
 * drawn when at least 2% of its box, and 4 pixels, differ from the box's own colour, on at least
 * LETTER_ROWS of its rows. Of a screen's picture (`page` false) half must be drawn, and never more
 * than 3: a line under something the page does not know of (a bar, the browser's own window) is
 * allowed for. Of a picture of the page (`page`) at most MOST_BLANK may be blank, and never fewer
 * than that half drawn. Where no line of main lies wholly in the page's picture, one that its foot cuts is looked
 * at by what is left of it (`leftAtFoot`). No line in view: nothing to judge by, `need` 0.
 */
export function judge(picture: Picture, boxes: TextBox[], at: Placement, view: Viewport, page = false) {
	const margin = MARGIN;
	const looked: Looked[] = [];
	const look = (b: TextBox, cut = false) => {
		const box = {
			left: at.left + (b.left - view.visual.offsetLeft) * at.scale,
			top: at.top + (b.top - view.visual.offsetTop) * at.scale,
			width: b.width * at.scale,
			height: b.height * at.scale
		};
		if (cut) box.height = at.shownBottom - margin - box.top;
		if (box.left < 0 || box.left + box.width > picture.width + margin) return;
		if (box.top < at.shownTop + margin || box.top + box.height > at.shownBottom - margin) return;
		const { colour, ink, rows, area } = inkIn(picture, box);
		const high = Math.max(0, Math.min(picture.height, Math.ceil(box.top + box.height)) - Math.max(0, Math.floor(box.top)));
		looked.push({ text: b.text, box, colour, ink, rows, drawn: ink >= Math.max(4, 0.02 * area) && rows >= Math.max(2, Math.ceil(LETTER_ROWS * high)), main: b.main });
	};
	for (const b of boxes) {
		if (looked.length >= LINES) break;
		look(b);
	}
	if (page && !looked.some((l) => l.main)) for (const b of boxes) if (b.main && leftAtFoot(b, at, view) >= 0.5) look(b, true);
	const drawn = looked.filter((l) => l.drawn).length;
	// A picture of the page (`page`) may have MOST_BLANK lines blank; a screen's, of the bars, its old share, as a bar
	// the page knows nothing of may lie over its lines.
	const share = Math.min(3, Math.ceil(looked.length / 2));
	const need = page ? Math.max(share, looked.length - MOST_BLANK) : share;
	return { looked, drawn, need, ok: drawn >= need };
}

/** How much of a line that begins in the picture's rows is left above its foot, of 1; 1 too for one the foot does not cut. */
const leftAtFoot = (b: TextBox, at: Placement, view: Viewport) => {
	const top = at.top + (b.top - view.visual.offsetTop) * at.scale;
	return top < at.shownTop ? 1 : Math.min(1, (at.shownBottom - MARGIN - top) / (b.height * at.scale));
};

const where = (l: Looked) => `"${l.text}" at ${Math.round(l.box.left)},${Math.round(l.box.top)} ${Math.round(l.box.width)}x${Math.round(l.box.height)}`;

/**
 * The failure's words: what was looked at and found blank; `main`, none of the page's own lines was drawn.
 * No line drawn at all, the bars' included, says so outright, with the fonts' state: a picture with no
 * letters anywhere (Chrome on an Android 14 emulator for 43 s, its boxes and colours all drawn, trial run
 * 52138395834) is the browser's drawing, and a font still loading would show the fallback's letters.
 */
export function blankMessage(what: string, verdict: ReturnType<typeof judge>, looks: number, main = false, fonts?: Fonts): string {
	const blank = verdict.looked.filter((l) => !l.drawn && (!main || l.main));
	const none = verdict.looked.length > 0 && verdict.drawn === 0;
	if (none) {
		const bars = verdict.looked.some((l) => !l.main) ? ', bars included' : '';
		const font = fonts ? `; fonts: document.fonts.status "${fonts.status}", ${fonts.failed} face${fonts.failed === 1 ? '' : 's'} failed` : '';
		return (
			`${what}: the browser drew no text at all on the page${bars}: 0 of ${verdict.looked.length} lines drawn, ` +
			`at ${looks} look${looks === 1 ? '' : 's'} ${LOOK_MS / 1000} s apart${font}; all one colour: ` +
			blank
				.slice(0, 4)
				.map(seen)
				.join('; ')
		);
	}
	const said = main
		? `none of the page's own lines (in main) is drawn, ${verdict.looked.filter((l) => l.main).length} looked at; ${verdict.drawn} of ${verdict.looked.length} lines drawn in all`
		: `${verdict.drawn} of ${verdict.looked.length} lines drawn, ${verdict.need} needed`;
	return (
		`${what}: the picture shows nothing drawn where the page has its text: ${said}, ` +
		`at ${looks} look${looks === 1 ? '' : 's'} ${LOOK_MS / 1000} s apart; all one colour: ` +
		blank
			.slice(0, 4)
			.map(seen)
			.join('; ')
	);
}

/** A blank line as the picture had it: its ground, the pixels that differ, and on how few rows where any. */
const seen = (l: Looked) => `${where(l)} (${l.colour}, ${l.ink} pixels otherwise${l.ink && l.rows !== undefined ? `, on ${l.rows} of ${Math.round(l.box.height)} rows` : ''})`;

/** One look: the page's lines, its viewport and a picture, with where the viewport lies in it. */
export interface Look {
	png: Buffer;
	boxes: TextBox[];
	viewport: Viewport;
	place: (picture: Picture) => Placement;
	/** Lines of main shown below the view, those in view something covers, and the fonts (page/drawn.ts `textBoxes`). */
	below?: number;
	covered?: Covered[];
	fonts?: Fonts;
	/** Lines in view the page left out as not shown (page/drawn.ts `textBoxes`). */
	leftOut?: LeftOut;
	/** The lines measured again once the picture was taken; empty where they could not be. */
	after?: TextBox[];
	/** The page's placing marks were drawn once this picture was taken (Device.pagePlace). */
	marked?: boolean;
	/** Pictures of a screen all one colour before this one, the page not touched (Device.pagePlace). */
	waited?: number;
}

/** How far a line may have moved between the two measures and still be the one pictured (CSS px). */
const STOOD = 2;

/** The lines of a look that stood where they were from before its picture to after it. */
function stoodStill(boxes: TextBox[], after: TextBox[] | undefined): TextBox[] {
	if (!after) return boxes;
	const near = (a: number, b: number) => Math.abs(a - b) <= STOOD;
	return boxes.filter((b) => after.some((a) => a.text === b.text && near(a.left, b.left) && near(a.top, b.top) && near(a.width, b.width) && near(a.height, b.height)));
}

/** The lines measured again after a look's picture: what changed while it was taken is not judged by it. */
async function measuredAgain(d: Device): Promise<TextBox[]> {
	return d.call('textBoxes', [200], { again: true }).then(
		({ boxes }) => boxes,
		() => []
	);
}

/**
 * Takes looks until a picture shows the page drawn, LOOKS at most, and returns that picture (to be
 * written where the scenario keeps it); throws with what was blank after the last, `written` given the
 * last picture first. `whole`: the picture is of the page's viewport, so the page's own part (`main`)
 * decides: one of its lines in view must be drawn besides the share of all lines, or the menus and
 * bars round a page that shows nothing would carry the verdict (the content faded out: all green, and
 * bars drawn over a blank short page). In a low window (under LOW) whose page has its own text only
 * below the view, the other lines judge it and a note says so. A screen's picture (the bars') may show
 * no text; it returns a note when it had none in view to judge by.
 */
export async function drawnPicture(
	what: string,
	take: (look: number) => Promise<Look>,
	written?: (png: Buffer) => Promise<void>,
	whole = true
): Promise<{ png: Buffer; note?: string }> {
	/** A look whose picture showed none of the page's text, after which its marks were drawn (iOS). */
	let touched = false;
	/** A look before failed: one that passes later was drawn late, and says so. */
	let failedBefore = false;
	for (let look = 1; ; look++) {
		let taken: Look;
		try {
			taken = await take(look);
		} catch (error) {
			// No mark showed: a screen with nothing of the page drawn. Looked at again, and kept, as a blank picture is.
			if (!(error instanceof Unplaced)) throw error;
			touched = true;
			failedBefore = true;
			if (look < LOOKS) {
				await delay(LOOK_MS);
				continue;
			}
			await written?.(error.png);
			const state = error.fonts ? `; fonts: document.fonts.status "${error.fonts.status}", ${error.fonts.failed} face${error.fonts.failed === 1 ? '' : 's'} failed` : '';
			throw Error(`${what}: ${error.message}, at ${look} looks: the browser may have drawn nothing at all on the screen${state}`);
		}
		const { png, boxes: measured, viewport, place, below = 0, covered = [], fonts, leftOut, after } = taken;
		// Only the lines that stood where they were from before the picture to after it are judged; where most of
		// them did not, the page changed as a whole while it was pictured, and the look tells nothing.
		const boxes = stoodStill(measured, after);
		const changed = measured.length - boxes.length;
		const unsettled = measured.length > 0 && boxes.length < Math.ceil(measured.length / 2);
		const picture = decode(png);
		const at = place(picture);
		const verdict = judge(picture, boxes, at, viewport, whole);
		const verdictOf = (): { note?: string } | string => {
			if (unsettled)
				return `${what}: the page changed while it was pictured: of ${measured.length} lines measured before the picture, ${boxes.length} stood where they were after it, at ${look} looks ${LOOK_MS / 1000} s apart`;
			// Something was there to judge and nothing of it was: no picture of the page, whatever stands in it.
			const left = changed + (leftOut?.clipped ?? 0) + (leftOut?.closed ?? 0) + (leftOut?.untilFound ?? 0);
			if (!whole) {
				if (!verdict.looked.length && left) return `${what}: none of the page's lines in view could be judged (${changed} changed while they were pictured, ${left - changed} not shown), at ${look} looks`;
				if (!verdict.looked.length) return { note: `${what}: no text in view to judge the picture by` };
				return verdict.ok ? {} : blankMessage(what, verdict, look, false, fonts);
			}
			// Its own lines in view may all stand at the picture's foot, with less than half of each left: they are as good as below.
			const atFoot = measured.filter((b) => b.main && leftAtFoot(b, at, viewport) < 0.5).length;
			if (measured.filter((b) => b.main).length > atFoot) {
				// None of its own lines drawn says so first: bars drawn over a blank page are no page, whatever their share.
				const own = verdict.looked.some((l) => l.main);
				if (own && !verdict.looked.some((l) => l.main && l.drawn) && verdict.drawn) return blankMessage(what, verdict, look, true);
				if (!verdict.ok) return blankMessage(what, verdict, look, false, fonts);
				return verdict.looked.some((l) => l.main && l.drawn) ? {} : blankMessage(what, verdict, look, true);
			}
			const high = Math.round(viewport.visual.height);
			// Its own text in view under something as high as half the window (a sheet, a dialog) is not text
			// below the view: the way is closed. Under a bar it is, and the note names it.
			const sheet = covered.find((c) => c.high > viewport.visual.height / 2);
			if (below + atFoot > 0 && high < LOW && verdict.looked.length && !sheet) {
				if (!verdict.ok) return blankMessage(what, verdict, look, false, fonts);
				const under = covered.length ? `; ${covered.length} in view covered: ${covered.slice(0, 3).map((c) => `"${c.text}" under ${c.by}`).join('; ')}` : '';
				return { note: `${what}: the page's own text is below the view (${below + atFoot} lines, the window ${high} px high${under}), judged by the ${verdict.looked.length} lines in view` };
			}
			if (sheet) return `${what}: the page's own text in view is covered ("${sheet.text}" under ${sheet.by}, ${Math.round(sheet.high)} px high), at ${look} looks`;
			return `${what}: no line of the page's own text (in main) can be seen, at ${look} looks`;
		};
		let passed = verdictOf();
		// Drawing the marks makes the browser paint: a page blank before them and drawn after is no page drawn.
		if (typeof passed !== 'string' && touched) passed = `${what}: the picture showed none of the page's text until the placing marks were drawn over it`;
		if (taken.marked && verdict.looked.length && !verdict.drawn) touched = true;
		// Lines that changed under the picture are judged by the next one, as long as there is one.
		if (typeof passed !== 'string' && changed && look < LOOKS) {
			await delay(LOOK_MS);
			continue;
		}
		// Passed with lines still blank (a page half drawn: 3 of 8 are enough), say which, beside any other note.
		const blank = verdict.looked.filter((l) => !l.drawn);
		const half = blank.length ? `${what}: only ${verdict.drawn} of ${verdict.looked.length} lines drawn; blank: ${blank.slice(0, 4).map(where).join('; ')}` : '';
		// Blank at first and drawn later: slow. Said, not hidden; a look again only for lines that changed is not that.
		const late = failedBefore ? `${what}: drawn only at look ${look} of ${LOOKS}` : taken.waited ? `${what}: drawn late, by itself: the screen was all one colour in ${taken.waited} picture${taken.waited === 1 ? '' : 's'} before` : '';
		// What was not judged, said with the count of what was: "0 blank" must never stand for "nothing judged".
		const out = [
			leftOut?.closed && `${leftOut.closed} in a closed details`,
			leftOut?.untilFound && `${leftOut.untilFound} in a part closed until found`,
			leftOut?.clipped && `${leftOut.clipped} cut off by their box`,
			changed && `${changed} changed while it was pictured`
		].filter(Boolean);
		const omitted = out.length ? `${what}: ${verdict.looked.length} lines judged; left out: ${out.join(', ')}` : '';
		const notes = typeof passed === 'string' ? [] : [passed.note, half, late, omitted].filter(Boolean);
		const outcome = typeof passed !== 'string' && notes.length ? { note: notes.join(' | ') } : passed;
		if (typeof outcome !== 'string') return { png, ...outcome };
		failedBefore = true;
		if (look < LOOKS) {
			await delay(LOOK_MS);
			continue;
		}
		await written?.(png);
		throw Error(outcome);
	}
}

/**
 * A look whose screen showed none of the page's placing marks (Device.pagePlace), with that screen. A
 * screen with nothing of the page drawn shows no mark either: drawnPicture looks again, as at a blank
 * picture, and keeps this one.
 */
export class Unplaced extends Error {
	readonly png: Buffer;
	readonly fonts?: Fonts;
	constructor(png: Buffer, fonts?: Fonts) {
		super('the page could not be found on the screen: none of its placing marks showed where the others put it');
		this.png = png;
		this.fonts = fonts;
	}
}

/** An Unplaced look given the fonts' state of the same look, for its message. */
const withFonts =
	(fonts: Fonts | undefined) =>
	(error: unknown): never => {
		throw error instanceof Unplaced ? new Unplaced(error.png, fonts) : error;
	};

/**
 * A picture of the whole screen and where its marks put the page (Device.pagePlace), `bars` (screen
 * pixels) taken off the rows it shows where given.
 */
async function placedLook(pagePlace: NonNullable<Device['pagePlace']>, bars?: { top: number; bottom: number }) {
	const { png, place: at, waited } = await pagePlace();
	if (!at) throw new Unplaced(png);
	return {
		png,
		waited,
		place: (picture: Picture): Placement =>
			bars ? { ...at, shownTop: Math.max(at.shownTop, bars.top), shownBottom: Math.min(at.shownBottom, picture.height - bars.bottom) } : at
	};
}

/** How often an emulator's page that is one colour all over is pictured again, after 1, 2, 3 and 4 s. */
const BLANK_LOOKS = 4;

/**
 * A look at the page's viewport (Device.screenshot's `viewport`); `desktop`, in a desktop's window. A
 * device that finds the page by its marks (`pagePlace`, iOS) gives the whole screen and that place. There
 * and on Android a page that is one colour all over is waited for and said (`waited`): a slow emulator showed
 * the check-in's page 3 s after the third look at it (android-32-tablet-firefox-2, CI run 53067669551). Letters
 * missing among boxes of other colours are not that: the page is there, and is judged at once. Only the first
 * `look` of a picture waits: a page blank through it is given no more time.
 */
export async function viewportLook(d: Device, desktop: boolean, look = 1, pause: (ms: number) => Promise<unknown> = delay, waited = 0): Promise<Look> {
	const { boxes, viewport, below, covered, fonts, leftOut } = await d.call('textBoxes', [24], { again: true });
	if (d.pagePlace) {
		const placed = await placedLook(d.pagePlace.bind(d)).catch(withFonts(fonts));
		return { ...placed, marked: true, boxes, viewport, below, covered, fonts, leftOut, after: await measuredAgain(d) };
	}
	const png = await d.screenshot('viewport');
	if (!desktop && look === 1 && waited < BLANK_LOOKS && allOneColour(decode(png), 0, Infinity)) {
		await pause((waited + 1) * 1000);
		return viewportLook(d, desktop, look, pause, waited + 1);
	}
	return { png, waited, boxes, viewport, below, covered, fonts, leftOut, after: await measuredAgain(d), place: () => viewportPlacement(png, viewport, desktop) };
}

/** A look at the whole screen, bars included, with the bars measured then (a device with bars). */
export async function screenLook(d: Device, measure: NonNullable<Device['bars']>['measure']): Promise<Look> {
	const { boxes, viewport, fonts, leftOut } = await d.call('textBoxes', [24], { again: true });
	const bars = await measure();
	if (d.pagePlace) {
		const placed = await placedLook(d.pagePlace.bind(d), bars).catch(withFonts(fonts));
		return { ...placed, marked: true, boxes, viewport, fonts, leftOut, after: await measuredAgain(d) };
	}
	const png = await d.screenshot('screen');
	return { png, boxes, viewport, fonts, leftOut, after: await measuredAgain(d), place: (picture) => screenPlacement(picture, viewport, bars) };
}
