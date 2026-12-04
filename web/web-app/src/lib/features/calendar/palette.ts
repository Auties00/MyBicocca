import { calendarIdOf, type CalendarEvent, type SystemSource } from './model.ts';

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

/** The colour the user gave each calendar, by calendar id; calendars without one are absent. */
export type CalendarColors = ReadonlyMap<string, Swatch>;

const noColors: CalendarColors = new Map();

/**
 * The swatch of `event`: in progress first, then its calendar's colour. Without one, a lesson
 * hashes its course's name, so the lectures and the lab of a course match; the user's event takes
 * the colour of the course it is linked to, else hashes its own title; the other feeds have their
 * own swatch.
 */
export function eventSwatch(
	event: CalendarEvent,
	inProgress = false,
	colors: CalendarColors = noColors
): Swatch {
	if (inProgress) return inProgressSwatch;
	const chosen = colors.get(calendarIdOf(event));
	if (chosen) return chosen;
	switch (event.source) {
		case 'lesson':
			return lessonPool[lessonSwatchIndex(event.title, event.id)];
		case 'user':
			return lessonPool[lessonSwatchIndex(event.courseName || event.title, event.seriesId)];
		default:
			return sourceSwatches[event.source];
	}
}

/**
 * The accent of `swatch` as a CSS colour, for where one element shows several swatches (a
 * gradient over the course colours). The same formula as `--sw-accent` in swatch.css.
 */
export function swatchAccent({ hue, chroma }: Swatch): string {
	return `light-dark(oklch(60% ${0.16 * chroma} ${hue}), oklch(74% ${0.14 * chroma} ${hue}))`;
}

/** Three colours of the pool, standing for the per-course colours of lessons. */
export const courseSample: readonly Swatch[] = [lessonPool[3], lessonPool[5], lessonPool[0]];

/** A conic gradient over `courseSample`: what an uncoloured calendar of courses looks like. */
export const courseGradient = `conic-gradient(${courseSample
	.map((swatch, index) => `${swatchAccent(swatch)} ${index * 120}deg ${(index + 1) * 120}deg`)
	.join(', ')})`;
