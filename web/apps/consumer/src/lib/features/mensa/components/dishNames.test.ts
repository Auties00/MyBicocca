import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { cut, styles } from '#lib/testing/styles.ts';

it('a dish is named in full at every width: who cannot eat something looks for it there', () => {
	const name = '.dish-name strong';
	for (const width of [195, 320, 390, 1280])
		for (const large of [false, true]) {
			const rules = styles('features/mensa/components/DishRow.svelte', name, width, large);
			// It found the name's own rules, not nothing.
			expect(rules['font-weight'], `${width} px`).toBeTruthy();
			expect(cut(rules), `${width} px`).toBe(false);
		}
});

/* In a window 195 px wide (a phone's page zoomed to 200%) it had a letter's width beside the picture. */
it('on a zoomed page or with large text on a phone a dish has the whole row, under its picture and its star', () => {
	const row = 'features/mensa/components/DishRow.svelte';
	for (const width of [195, 319])
		expect(styles(row, '.dish-name', width)['grid-area']).toBe('2 / 1 / 3 / -1');
	expect(styles(row, '.dish-name', 320)).not.toHaveProperty('grid-area');
	expect(styles(row, '.dish-name', 390, true)['grid-area']).toBe('2 / 1 / 3 / -1');
	expect(styles(row, '.dish-name', 600, true)).not.toHaveProperty('grid-area');
});

/* The style and the script ask the same width: else a dish pressed there shows its details nowhere. */
it('a dish opens beside the menu exactly where the page has its side column', () => {
	const source = readFileSync(new URL('./MensaPage.svelte', import.meta.url), 'utf8');
	const asked = /const TWO_COL_MIN = (\d+);/.exec(source)?.[1];
	expect(asked).toBeDefined();
	expect(source).toMatch(
		new RegExp(`@container page \\(width >= ${asked}px\\) \\{\\s*\\.workspace \\{`)
	);
});
