// Whether the screen's colour scheme reached the page (areas/start.ts "the screen's colour scheme reaches
// the page"): what to skip, and the failure's words.
import type { Screen, Target } from '../config/schema.ts';
import { imageChromeBelow } from '../config/android.ts';

/** Why the check cannot run for this configuration, or undefined when it can. */
export function schemeSkip(target: Target, screen: Pick<Screen, 'dark'> | undefined): string | undefined {
	if (screen?.dark === undefined) return 'This configuration sets no colour scheme';
	// Chrome 69 of the API 28 image answers no page call on purpose: only its screen is read.
	if (target.kind === 'android' && imageChromeBelow(target)) return "The image's own Chrome has no page to ask: only its screen is read";
	return undefined;
}

const said = (dark: boolean) => (dark ? 'dark' : 'light');

/** The failure's words when the page sees another colour scheme than the screen sets, else undefined. */
export const schemeMismatch = (want: boolean, seen: boolean): string | undefined =>
	want === seen ? undefined : `The screen is set ${said(want)}, the page sees prefers-color-scheme: ${said(seen)}`;
