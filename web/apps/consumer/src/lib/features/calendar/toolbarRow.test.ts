import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { oneRowMin } from './toolbarRow.ts';

/* What title and controls take in one row beside the docked panel, in Italian, by the text's size (Chromium). */
it.each([
	[1, 1085],
	[1.125, 1143],
	[1.25, 1162],
	[1.375, 1180],
	[1.5, 1198],
	[1.75, 1260]
])('at %d times the text the bar takes two rows until it has %d px', (scale, needs) => {
	expect(oneRowMin({ docked: true, longLabels: true, scale })).toBeGreaterThanOrEqual(needs);
});

it('a 13-inch iPad on its side, with 1040 px for the bar, has it in two rows', () => {
	for (const scale of [1, 1.375])
		expect(oneRowMin({ docked: true, longLabels: true, scale })).toBeGreaterThan(1040);
});

it('short words, no panel beside them, have one row once the views have their whole width', () => {
	/* In English, from 880 px on, "Day", "Week" and "Month" ran into each other; at 1001 they do not. */
	const least = oneRowMin({ docked: false, longLabels: false, scale: 1 });
	expect(least).toBeGreaterThanOrEqual(1001);
	expect(least).toBeLessThan(oneRowMin({ docked: false, longLabels: true, scale: 1 }));
});

it('the bar goes by it, and by the size of the text as it is now', () => {
	const file = new URL('./components/CalendarToolbar.svelte', import.meta.url);
	const text = readFileSync(file, 'utf8');
	expect(text).toMatch(/const scale = textScale\(\);/);
	expect(text).toMatch(/return oneRowMin\(\{ docked, longLabels, scale \}\);/);
	expect(text).toMatch(/headerWidth < oneRow\)/);
});
