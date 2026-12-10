import { lessonPool, type Swatch } from '#lib/features/calendar/palette.ts';

/*
 * A calendar's colour is one of sixteen stable names, in the order of the lesson pool (and of
 * Android's EventPalette), so the name picks the swatch by index on both platforms. Only the name
 * is stored, never a hue or an ARGB value.
 */

export const colorKeys = [
	'orange',
	'amber',
	'yellow',
	'lime',
	'green',
	'teal',
	'cyan',
	'sky',
	'blue',
	'indigo',
	'violet',
	'purple',
	'fuchsia',
	'pink',
	'stone',
	'zinc'
] as const;

export type ColorKey = (typeof colorKeys)[number];

interface KeyColors {
	/** The RFC 7986 COLOR an export writes: a CSS colour name. */
	css: string;
	/** Android's light accent, which X-APPLE-CALENDAR-COLOR carries and imports snap to. */
	hex: string;
}

const keyColors: Readonly<Record<ColorKey, KeyColors>> = {
	orange: { css: 'orange', hex: '#EA580C' },
	amber: { css: 'goldenrod', hex: '#D97706' },
	yellow: { css: 'yellow', hex: '#CA8A04' },
	lime: { css: 'lime', hex: '#65A30D' },
	green: { css: 'green', hex: '#16A34A' },
	teal: { css: 'teal', hex: '#0D9488' },
	cyan: { css: 'cyan', hex: '#0891B2' },
	sky: { css: 'deepskyblue', hex: '#0284C7' },
	blue: { css: 'blue', hex: '#2563EB' },
	indigo: { css: 'indigo', hex: '#4F46E5' },
	violet: { css: 'violet', hex: '#7C3AED' },
	purple: { css: 'purple', hex: '#9333EA' },
	fuchsia: { css: 'fuchsia', hex: '#C026D3' },
	pink: { css: 'pink', hex: '#DB2777' },
	stone: { css: 'dimgray', hex: '#57534E' },
	zinc: { css: 'slategray', hex: '#52525B' }
};

export function isColorKey(value: unknown): value is ColorKey {
	return typeof value === 'string' && (colorKeys as readonly string[]).includes(value);
}

export function colorKeyIndex(key: ColorKey): number {
	return colorKeys.indexOf(key);
}

export function colorKeySwatch(key: ColorKey): Swatch {
	return lessonPool[colorKeyIndex(key)];
}

export function colorKeyCss(key: ColorKey): string {
	return keyColors[key].css;
}

export function colorKeyHex(key: ColorKey): string {
	return keyColors[key].hex;
}

/** The key a COLOR value names, as a key or as the CSS name exports write; case is ignored. */
export function colorKeyFromName(value: string): ColorKey | null {
	const name = value.trim().toLowerCase();
	return colorKeys.find((key) => key === name || keyColors[key].css === name) ?? null;
}

function rgb(hex: string): [number, number, number] | null {
	const match = /^#?([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(hex.trim());
	if (!match) return null;
	const value = Number.parseInt(match[1], 16);
	return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

/**
 * The key nearest to `hex` (`#RRGGBB` or `#RRGGBBAA`, as Apple writes it), by squared RGB distance
 * to the light accents; the earlier key wins a tie. Null when `hex` isn't a colour.
 */
export function snapToColorKey(hex: string): ColorKey | null {
	const target = rgb(hex);
	if (!target) return null;
	let best: ColorKey | null = null;
	let bestDistance = Infinity;
	for (const key of colorKeys) {
		const [r, g, b] = rgb(keyColors[key].hex)!;
		const distance = (r - target[0]) ** 2 + (g - target[1]) ** 2 + (b - target[2]) ** 2;
		if (distance < bestDistance) {
			best = key;
			bestDistance = distance;
		}
	}
	return best;
}

/** The first key no calendar uses yet, or the least used one once all sixteen are taken. */
export function nextFreeColorKey(used: Iterable<ColorKey | null>): ColorKey {
	const counts = new Map<ColorKey, number>(colorKeys.map((key) => [key, 0]));
	for (const key of used) if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
	return colorKeys.reduce((best, key) => (counts.get(key)! < counts.get(best)! ? key : best));
}
