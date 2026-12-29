import { expect, it } from 'vitest';
import { styles } from '#lib/testing/styles.ts';

const rules = styles('ui/TurnPhone.svelte', '.message', 874);

/** The four sides of a rule in pixels, the page moved up by so much and no notch. */
function sides(value: string, moved: number) {
	const [top, right = top, bottom = top, left = right] = value
		.replaceAll('var(--vv-top)', `${moved}px`)
		.replaceAll(/var\(--safe-\w+\)/g, '0px')
		.replaceAll(/calc\(([^)]*)\)/g, (_, sum: string) =>
			String(sum.split(' + ').reduce((all, term) => all + product(term), 0))
		)
		.trim()
		.split(/\s+/)
		.map(Number.parseFloat);
	return { top, right, bottom, left };
}
const product = (term: string) =>
	term.split(' * ').reduce((all, factor) => all * Number.parseFloat(factor), 1);

/* Read on iOS 27.2, turned with the keys up: the window 402 px high, all that is fixed 124 px above. */
it.each([0, 124])('the message to turn the phone covers a window moved up by %i px', (moved) => {
	const high = 402;
	const inset = sides(rules.inset, moved);
	const padding = sides(rules.padding, moved);
	const top = inset.top - moved;
	const bottom = high - inset.bottom - moved;
	expect(top).toBeLessThanOrEqual(0);
	expect(bottom).toBeGreaterThanOrEqual(high);
	expect(inset).toMatchObject({ right: 0, left: 0 });
	/* Its words in the middle of what is seen. */
	expect((top + padding.top + bottom - padding.bottom) / 2).toBe(high / 2);
});
