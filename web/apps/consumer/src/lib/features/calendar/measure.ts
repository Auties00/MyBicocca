import { createSubscriber } from 'svelte/reactivity';
import { clockTime, displayTitle, timeRange } from './format.ts';
import { FULL_PADDING, LINE_PADDING, TIGHT_PADDING, type CardText } from './layout.ts';
import { compactLabel, type CalendarEvent } from './model.ts';

/**
 * Text widths at the event cards' fonts, measured on a canvas so a card knows what it can print
 * before it renders. They are measured again once the web fonts arrive, and when the text size
 * changes with the page open (app.html).
 */
let context: CanvasRenderingContext2D | null | undefined;
let family = '';
let remPx = 16;
/** How much larger than their computed size the browser draws letters by itself. */
let zoom = 1;
/** Under the default size on iOS, small text stops at 11px (the styles' smallText.ts). */
let small = false;
const widths = new Map<string, number>();

if (typeof document !== 'undefined') {
	document.fonts.addEventListener('loadingdone', () => widths.clear());
	addEventListener('mybicocca:textsize', () => {
		widths.clear();
		context = undefined;
	});
}

/* Whoever measured in an effect or a derived measures again once a font arrives or the text size changes. */
const textChanged = createSubscriber((update) => {
	document.fonts.addEventListener('loadingdone', update);
	addEventListener('mybicocca:textsize', update);
	return () => {
		document.fonts.removeEventListener('loadingdone', update);
		removeEventListener('mybicocca:textsize', update);
	};
});

/** Card fonts as weight, size in rem ({@link fontPx}) and tracking in em; they match EventCard's styles. */
export const cardFonts = {
	title: [600, 0.875, -0.005],
	titleSmall: [600, 0.75, 0],
	time: [600, 0.6875, 0.03],
	timeSmall: [600, 0.625, 0],
	label: [600, 0.625, 0],
	small: [500, 0.5625, 0],
	place: [500, 0.6875, 0],
	line: [600, 0.5625, 0]
} as const satisfies Record<string, readonly [number, number, number]>;

type CardFont = (typeof cardFonts)[keyof typeof cardFonts];

/** The widths the font has its letters in, for a line that is too wide for its card. */
const STRETCHES = ['normal', 'semi-condensed', 'condensed'] as const;
export type Stretch = (typeof STRETCHES)[number];

/* EventCard's styles set the narrowest letters closer too. */
const tracked = (tracking: number, stretch: Stretch) =>
	stretch === 'condensed' ? -0.02 : tracking;

function canvas(): CanvasRenderingContext2D | null {
	if (context !== undefined) return context;
	context = document.createElement('canvas').getContext('2d');
	const root = getComputedStyle(document.documentElement);
	family = root.getPropertyValue('--font-ui').trim() || 'sans-serif';
	remPx = parseFloat(root.fontSize) || 16;
	// Some browsers enlarge the text and not its computed size: app.html measures it.
	zoom = (16 * parseFloat(root.getPropertyValue('--text-scale')) || remPx) / remPx;
	small = document.documentElement.hasAttribute('data-small-text');
	return context;
}

/** `size` rem as EventCard's styles set it: at the design's size, 11px at least. */
const fontSize = (size: number) => `max(${size}rem, ${small ? '11px' : 'min(0.6875rem, 11px)'})`;

/**
 * What `size` rem of text is drawn at, in px. The page says it: Firefox's zoom of the text alone
 * enlarges a style's px too.
 */
function fontPx(size: number): number {
	if (typeof document === 'undefined') return Math.max(size * remPx, 11);
	const key = `px/${size}`;
	let px = widths.get(key);
	if (px === undefined) {
		const sample = document.createElement('span');
		sample.style.fontSize = fontSize(size);
		document.body.append(sample);
		px = parseFloat(getComputedStyle(sample).fontSize);
		sample.remove();
		widths.set(key, px);
	}
	return zoom * px;
}

/**
 * The rem in which a style asks for letters drawn at `px`. Not its px, which Firefox's zoom of the
 * text alone would enlarge.
 */
export function drawnRem(px: number): number {
	if (typeof document !== 'undefined') {
		textChanged();
		canvas();
	}
	return px / zoom / remPx;
}

function linesPx(fonts: readonly CardFont[], lineHeight: number): number {
	if (typeof document !== 'undefined') {
		textChanged();
		canvas();
	}
	return fonts.reduce((sum, [, size]) => sum + fontPx(size) * lineHeight, 0);
}

/** The height a card needs for these lines whole, in px: its padding above them, 2px between. */
export function linesHeight(...fonts: CardFont[]): number {
	return linesPx(fonts, 1.3) + 4 + 2 * fonts.length;
}

/** The width of `text` before its tracking, in CSS px, measured on an element of the page. */
function drawnWidth(
	text: string,
	weight: number,
	size: number,
	stretch: Stretch,
	digits = 'normal'
) {
	const sample = document.createElement('span');
	sample.style.cssText = `position: absolute; visibility: hidden; white-space: pre; font: ${stretch} ${weight} ${fontSize(size)} ${family}; font-variant-numeric: ${digits}`;
	sample.textContent = text;
	document.body.append(sample);
	const { width } = sample.getBoundingClientRect();
	sample.remove();
	return width;
}

/** The width of `text` in CSS px, up to the next quarter; an estimate where there is no canvas. */
export function textWidth(
	text: string,
	[weight, size, normal]: CardFont,
	stretch: Stretch = 'normal'
): number {
	if (typeof document !== 'undefined') textChanged();
	const tracking = tracked(normal, stretch);
	const key = `${weight}/${size}/${tracking}/${stretch}/${text}`;
	const known = widths.get(key);
	if (known !== undefined) return known;
	const ctx = typeof document === 'undefined' ? null : canvas();
	const px = fontPx(size);
	let width: number;
	if (ctx) {
		if (stretch === 'normal') {
			ctx.font = `${weight} ${px}px ${family}`;
			width = ctx.measureText(text).width;
		} else {
			// On a canvas Safari 17 only knows the ordinary letters.
			width = drawnWidth(text, weight, size, stretch);
		}
		width += text.length * tracking * px;
	} else {
		width = text.length * px * 0.55;
	}
	width = Math.ceil(width * 4) / 4;
	widths.set(key, width);
	return width;
}

/**
 * The width of a time or a place, whose digits are all as wide as each other (`tabular-nums`): a
 * canvas only measures the ordinary ones, up to 2px off for "11:30".
 */
function timeWidth(text: string, font: CardFont, stretch: Stretch = 'normal'): number {
	if (typeof document === 'undefined') return textWidth(text, font, stretch);
	const [weight, size, normal] = font;
	const tracking = tracked(normal, stretch);
	// Each run by itself: side by side they would be set closer than the digits between them let them.
	const signs = text
		.split(/\d+/)
		.filter(Boolean)
		.reduce((sum, run) => sum + textWidth(run, font, stretch), 0);
	const key = `digit/${weight}/${size}/${stretch}`;
	let digit = widths.get(key);
	if (digit === undefined) {
		digit = drawnWidth('0000000000', weight, size, stretch, 'tabular-nums') / 10;
		widths.set(key, digit);
	}
	return signs + text.replace(/\D/g, '').length * (digit + tracking * fontPx(size));
}

/** How narrow a card sets a time or a place for the room it has; undefined where nothing fits. */
export const stretchFor = (text: string, font: CardFont, room: number, width = timeWidth) =>
	STRETCHES.find((stretch) => width(text, font, stretch) <= room);

/** How narrow a one-line card sets its line; at the narrowest, the most letters stay before the dots. */
export function lineStretch(line: string, width: number, height: number): Stretch {
	// Drawn smaller where the card is lower than the line.
	const smaller = Math.min(1, height / linesPx([cardFonts.line], 1.2));
	return (
		stretchFor(line, cardFonts.line, (width - LINE_PADDING) / smaller, textWidth) ?? 'condensed'
	);
}

/**
 * What a full or tight card has the height for under its time: a line it would cut isn't drawn. The
 * empty 1px below the letters may go; the title's second line may lose its letters' tails, as on an
 * hour's card at the design's size.
 */
export function cardLines(title: string, width: number, height: number, full: boolean) {
	const titleFont: CardFont = full ? cardFonts.title : cardFonts.titleSmall;
	const line = linesPx([titleFont], 1.3);
	const small = linesPx([cardFonts.place], 1.3) + 2;
	// The card's padding and the time, 2px between.
	const above = 8 + linesPx([full ? cardFonts.time : cardFonts.timeSmall], 1.3) + 2;
	const oneLine = height < above + 1.8 * line;
	const room = width - (full ? FULL_PADDING : TIGHT_PADDING);
	const lines = !oneLine && textWidth(title, titleFont) > room ? 2 : 1;
	const left = height + 1 - above - lines * line;
	return {
		/** The title on one line. */
		oneLine,
		kind: left >= small,
		place: left >= 2 * small
	};
}

/** What a card would print, measured for {@link cardDensity}. */
export function cardText(event: CalendarEvent): CardText {
	const words = displayTitle(event).split(/\s+/);
	return {
		word: Math.max(0, ...words.map((word) => textWidth(word, cardFonts.title))),
		range: timeWidth(timeRange(event), cardFonts.time),
		rangeSmall: timeWidth(timeRange(event), cardFonts.timeSmall, 'semi-condensed'),
		label: textWidth(compactLabel(event), cardFonts.label, 'semi-condensed'),
		start: timeWidth(clockTime(event.start), cardFonts.small, 'condensed'),
		timeAndTitle: linesHeight(cardFonts.timeSmall, cardFonts.titleSmall),
		// 2px above and below, 1px between.
		timeAndTitleLow: linesPx([cardFonts.timeSmall, cardFonts.titleSmall], 1.2) + 5,
		// 3px below the title's letters may go.
		timeAndTitleFull: linesHeight(cardFonts.time, cardFonts.title) - 1,
		labelAndStart: linesHeight(cardFonts.label, cardFonts.small)
	};
}
