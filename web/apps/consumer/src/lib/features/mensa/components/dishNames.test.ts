import { expect, it } from 'vitest';
import { cut, styles } from '#lib/testing/styles.ts';

it('a dish is named in full at every width: who cannot eat something looks for it there', () => {
	for (const name of ['.dish-name strong', '.photo-label strong'])
		for (const width of [195, 320, 390, 1280])
			for (const large of [false, true]) {
				const rules = styles('features/mensa/components/MensaPage.svelte', name, width, large);
				// It found the name's own rules, not nothing.
				expect(rules.font ?? rules['font-weight'], `${name} ${width} px`).toBeTruthy();
				expect(cut(rules), `${name} ${width} px`).toBe(false);
			}
});

/* In a window 195 px wide (a phone's page zoomed to 200%) it had a letter's width beside the picture. */
it('on a zoomed page a dish has the whole row, under its picture and its star', () => {
	const page = 'features/mensa/components/MensaPage.svelte';
	for (const width of [195, 319])
		expect(styles(page, '.dish-name', width)['grid-area']).toBe('2 / 1 / 3 / -1');
	expect(styles(page, '.dish-name', 320)).not.toHaveProperty('grid-area');
});
