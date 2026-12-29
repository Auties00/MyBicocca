import { lightDark } from '#lib/ui/lightDark.ts';
import type { CalendarEvent, SystemSource } from './model.ts';

/**
 * Event colours. Each swatch is a hue (and a chroma scale for the two greys), rendered with
 * Carta's tonal structure by the `calendar-swatch` class of `swatch.css`: the same lightness for
 * every hue, so no lesson shouts louder than another. The hues are those of Android's
 * `EventPalette`, and lessons pick from the pool with the same hash, so a course has the same
 * colour on the phone and here.
 */
export interface Swatch {
	hue: number;
	/** 1 for colours, near 0 for the neutral swatches. */
	chroma: number;
}

const swatch = (hue: number, chroma = 1): Swatch => ({ hue, chroma });

/**
 * Orange, amber, yellow, lime, green, teal, cyan, sky, blue, indigo, violet, purple, fuchsia,
 * pink, stone, zinc: Android's pool order, which the hash indexes. Red stays out, for exams.
 */
export const lessonPool: readonly Swatch[] = [
	swatch(45),
	swatch(68),
	swatch(92),
	swatch(128),
	swatch(150),
	swatch(182),
	swatch(212),
	swatch(238),
	swatch(262),
	swatch(278),
	swatch(294),
	swatch(306),
	swatch(324),
	swatch(355),
	swatch(70, 0.12),
	swatch(285, 0.14)
];

export const sourceSwatches: Readonly<Record<Exclude<SystemSource, 'lesson'>, Swatch>> = {
	exam: swatch(25),
	deadline: swatch(55),
	appointment: swatch(276),
	library: swatch(186)
};

/** Emerald: whatever is happening right now. */
export const inProgressSwatch: Swatch = swatch(160);

/** Java's `String.hashCode`, over UTF-16 code units, as a signed 32-bit integer. */
export function javaHashCode(text: string): number {
	let hash = 0;
	for (let index = 0; index < text.length; index++) {
		hash = (Math.imul(31, hash) + text.charCodeAt(index)) | 0;
	}
	return hash;
}

/** The pool index of a lesson: its trimmed, lowercased title (its id when blank), hashed. */
export function lessonSwatchIndex(title: string, id: string): number {
	const key = title.trim().toLowerCase() || id;
	return (javaHashCode(key) & 0x7fffffff) % lessonPool.length;
}

/** The colour the user gave the feed of each event, by event id; events without one are absent. */
export type CalendarColors = ReadonlyMap<string, Swatch>;

const noColors: CalendarColors = new Map();

/**
 * The swatch of `event`: in progress first, then its feed's colour. Without one, a lesson hashes
 * its course's name, so the lectures and the lab of a course match; the other feeds have their own
 * swatch.
 */
export function eventSwatch(
	event: CalendarEvent,
	inProgress = false,
	colors: CalendarColors = noColors
): Swatch {
	if (inProgress) return inProgressSwatch;
	const chosen = colors.get(event.id);
	if (chosen) return chosen;
	return event.source === 'lesson'
		? lessonPool[lessonSwatchIndex(event.title, event.id)]
		: sourceSwatches[event.source];
}

/**
 * The accent of `swatch` as a CSS colour, for where one element shows several swatches (a
 * gradient over the course colours). The same formula as `--sw-accent` in swatch.css.
 */
export function swatchAccent({ hue, chroma }: Swatch): string {
	return lightDark(oklch(60, 0.16 * chroma, hue), oklch(74, 0.14 * chroma, hue));
}

/* Chrome before 111 has no oklch(): there the same colour as sRGB. */
const oklchSupported = typeof CSS === 'undefined' || CSS.supports('color', 'oklch(50% 0.1 10)');

/** `oklch()` of a lightness in percent, or the sRGB colour nearest it where the browser lacks it. */
function oklch(percent: number, chroma: number, hue: number): string {
	if (oklchSupported) return `oklch(${percent}% ${chroma} ${hue})`;
	const lightness = percent / 100;
	const a = chroma * Math.cos((hue * Math.PI) / 180);
	const b = chroma * Math.sin((hue * Math.PI) / 180);
	const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
	const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
	const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
	const channel = (linear: number) => {
		const encoded = linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055;
		return Math.round(Math.min(1, Math.max(0, encoded)) * 255);
	};
	const red = channel(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
	const green = channel(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
	const blue = channel(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
	return `rgb(${red}, ${green}, ${blue})`;
}

/** Three colours of the pool, standing for the per-course colours of lessons. */
export const courseSample: readonly Swatch[] = [lessonPool[3], lessonPool[5], lessonPool[0]];

/** A conic gradient over `courseSample`: what an uncoloured calendar of courses looks like. */
export const courseGradient = `conic-gradient(${courseSample
	.map((swatch, index) => `${swatchAccent(swatch)} ${index * 120}deg ${(index + 1) * 120}deg`)
	.join(', ')})`;
