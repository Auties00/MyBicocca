// iOS's text sizes, for the simulator that is set to one and for the checks that ask how large it is.

/** UIContentSizeCategory names as `simctl ui content_size` takes them, with their body text size. */
const CONTENT_SIZES = [
	['extra-small', 14],
	['small', 15],
	['medium', 16],
	['large', 17],
	['extra-large', 19],
	['extra-extra-large', 21],
	['extra-extra-extra-large', 23],
	['accessibility-medium', 28],
	['accessibility-large', 33],
	['accessibility-extra-large', 40],
	['accessibility-extra-extra-large', 47],
	['accessibility-extra-extra-extra-large', 53]
] as const;
type ContentSize = (typeof CONTENT_SIZES)[number][0];

/** How large the system's body text is at a text factor, in points. */
export const bodySize = (factor: number) => new Map<string, number>(CONTENT_SIZES).get(contentSize(factor))!;

/** The same, over its default (17 pt). */
export const bodyFactor = (factor: number) => bodySize(factor) / 17;

/** The content size whose body text is nearest the factor of the default (`large`, 17 pt). */
export function contentSize(factor: number): ContentSize {
	if (!(factor > 0)) throw Error(`Not a text factor: ${factor}`);
	let best: ContentSize = 'large';
	let distance = Infinity;
	for (const [name, points] of CONTENT_SIZES) {
		// Compared as ratios: 1.3 is as far from 1.2 as 1.2 from 1.1 is not.
		const d = Math.abs(Math.log((points / 17) / factor));
		if (d < distance - 1e-9) [best, distance] = [name, d];
	}
	return best;
}
