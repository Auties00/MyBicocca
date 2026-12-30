/** The screens of screenshots.json, and the pictures taken of them: one per language, size, palette and mode. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const APP = resolve(import.meta.dirname, '../..');

export const CATALOGUE = resolve(import.meta.dirname, 'screenshots.json');
export const SIZES = {
	desktop: { width: 1280, height: 800, deviceScaleFactor: 2 },
	tablet: { width: 820, height: 1180, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
	mobile: { width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true }
} as const;
export const MODES = ['light', 'dark'] as const;
export const PALETTES = ['bicocca', 'oceano', 'bosco'] as const;
export const DEFAULT_PALETTE = 'bicocca';

/** What one part takes in about three minutes on GitHub's machines. */
export const PICTURES_PER_PART = 120;

export type Size = keyof typeof SIZES;
export type Mode = (typeof MODES)[number];

/** One action on the page, after it has loaded. `sizes` limits it to those screen sizes. */
export interface Step {
	/** Clicks the first visible element the CSS selector matches. */
	click?: string;
	/** Clicks the first visible control whose text or label contains this. */
	text?: string;
	/** Clicks the first visible control whose text or label is this message, in the language of the picture. */
	message?: string;
	sizes?: Size[];
}

export interface Shot {
	name: string;
	/** The route, relative to the app's root, with its search params. */
	route: string;
	steps?: Step[];
	/** Files of the layout that only this screen shows (LAYOUT_ON_DEMAND in changed.ts). */
	opens?: string[];
}

export interface Catalogue {
	shots: Shot[];
	/** Pages without a picture, and why. */
	exempt: { routes: string[]; reason: string }[];
}

export interface Picture {
	shot: Shot;
	language: string;
	size: Size;
	palette: string;
	mode: Mode;
	/** Its place under the pictures' folder. */
	file: string;
}

export const readCatalogue = () => JSON.parse(readFileSync(CATALOGUE, 'utf8')) as Catalogue;

/** The languages the app declares, base language first, so a new translation is picked up. */
export function appLanguages(): string[] {
	const { baseLocale, locales } = JSON.parse(
		readFileSync(resolve(APP, 'project.inlang/settings.json'), 'utf8')
	) as { baseLocale: string; locales: string[] };
	return [baseLocale, ...locales.filter((locale) => locale !== baseLocale)];
}

export function picturesOf(
	shots: Shot[],
	of: { languages: string[]; sizes: Size[]; palettes: string[]; modes: Mode[] }
): Picture[] {
	return of.languages.flatMap((language) =>
		of.sizes.flatMap((size) =>
			of.palettes.flatMap((palette) =>
				of.modes.flatMap((mode) => {
					const folder = palette === DEFAULT_PALETTE ? mode : `${palette}-${mode}`;
					return shots.map((shot) => ({
						shot,
						language,
						size,
						palette,
						mode,
						file: `${language}/${size}/${folder}/${shot.name}.png`
					}));
				})
			)
		)
	);
}

/** `1/3`, `2/3`, `3/3`: as many parts as these pictures need, none when there are none. */
export function partsFor(pictures: number): string[] {
	const parts = Math.ceil(pictures / PICTURES_PER_PART);
	return Array.from({ length: parts }, (_, index) => `${index + 1}/${parts}`);
}

/** The pictures of one part, `2/3`: every picture is in exactly one, and no part has two more than another. */
export function partOf<T>(pictures: T[], part: string): T[] {
	const [, index, parts] = (/^([1-9]\d*)\/([1-9]\d*)$/.exec(part) ?? []).map(Number);
	if (!index || !parts || index > parts) throw new Error(`Not a part: ${part}`);
	const edge = (at: number) => Math.floor((at * pictures.length) / parts);
	return pictures.slice(edge(index - 1), edge(index));
}
