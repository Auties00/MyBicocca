import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { actionsFill, headingFills, textCutShort } from './lowDialog.ts';

const css = (component: string) => {
	const source = readFileSync(new URL(`../${component}`, import.meta.url), 'utf8');
	return source
		.slice(source.indexOf('<style>'))
		.replaceAll(/\/\*[^]*?\*\//g, '')
		.replaceAll(/\s+/g, ' ');
};

it('two actions under each other leave the question its room on a low page, and one row stays', () => {
	// 300% on an iPhone 17 (iOS 26.5): 215 px, of which a forgotten keyboard leaves 155.
	const stacked = 2 * 44 + 8 + 8;
	expect(actionsFill(155, stacked)).toBe(true);
	expect(actionsFill(215, stacked)).toBe(true);
	expect(actionsFill(322, stacked)).toBe(false);
	// One row, above the keyboard of a phone on its side and on a whole phone.
	const row = 44 + 8;
	expect(actionsFill(150, row)).toBe(false);
	expect(actionsFill(645, 44 + 24)).toBe(false);
});

it('a title and text that leave the form no room scroll with it, others stay in place', () => {
	// The PIN dialog in Chrome 159 on Android 16, 360 by 522 px: its text enlarged to 200%, and not.
	expect(headingFills(522, 452, 56 + 24)).toBe(true);
	expect(headingFills(522, 92, 44 + 24)).toBe(false);
	const rules = css('ui/Dialog.svelte');
	expect(rules).toMatch(
		/\[data-head-scrolls\]\) \.content \{ display: flex; flex-direction: column;[^}]* overflow: auto; \}/
	);
	expect(rules).toMatch(/\[data-head-scrolls\]\) \.body \{ overflow: visible; \}/);
});

it('what must be read before the actions has six lines above them, or stands before them', () => {
	// The canteen's order in Chromium: its title with the close button, and its two actions.
	expect(textCutShort(568, 176, 144, 2)).toBe(true); // 320 by 568 px, text at 200%
	expect(textCutShort(640, 128, 144, 2)).toBe(false); // 360 by 640 px, text at 200%
	expect(textCutShort(568, 102, 120, 1.5)).toBe(false);
	expect(textCutShort(568, 58, 68, 1)).toBe(false);
	// Smaller text asks for no less.
	expect(textCutShort(300, 58, 68, 0.8)).toBe(true);
	const page = readFileSync(
		new URL('../features/mensa/components/MensaPage.svelte', import.meta.url),
		'utf8'
	);
	expect(page).toMatch(/title=\{m\.mensa_review_order\(\)\}[^>]*\sreadFirst\s/);
});

it.each(['ui/Dialog.svelte', 'ui/Overlay.svelte'])(
	'a title keeps the room of a word, its buttons under it where there is none beside: %s',
	(component) => {
		const rules = css(component);
		expect(rules).toMatch(/\.head \{[^}]*flex-wrap: wrap;/);
		const [, rem] = /\.heading \{ flex: 1 1 min\(([\d.]+)rem, 100%\);/.exec(rules)!;
		// "Calendari", 98 px at the title's size; beside three buttons on a phone 320 px wide.
		expect(Number(rem) * 16).toBeGreaterThanOrEqual(98);
		expect(Number(rem) * 16 + 8 + 3 * 44 + 2 * 4).toBeLessThanOrEqual(320 - 16 - 12);
	}
);

it('nothing on a button of a narrow page runs out of it', () => {
	const narrow = css('ui/Button.svelte').split('@media (width < 320px)')[1];
	expect(narrow).toMatch(
		/\.btn:not\(\.icon-only\) \{[^}]*max-inline-size: 100%;[^}]*white-space: normal;/
	);
	expect(narrow).toMatch(/\.text \{ min-inline-size: 0; \}/);
	// base.css hyphenates the whole of so narrow a page: "An-nul-la".
	expect(narrow).toMatch(/\.btn[^}]* hyphens: manual;/);
});

it('what is typed in the search has a line of its own on a narrow page', () => {
	const narrow = css('shell/CommandPalette.svelte').split('@media (width < 200px)')[1];
	expect(narrow).toMatch(/\.field \{ flex-wrap: wrap;/);
	expect(narrow).toMatch(/input \{ flex: 1 0 100%; order: 1;/);
});

it.each([
	['ui/Overlay.svelte', '.overlay', 'data-short'],
	['ui/Dialog.svelte', '.dialog', 'data-tiny'],
	['shell/CommandPalette.svelte', '.palette', 'data-tiny']
])('what scrolls as a whole stays a flex column, its parts whole: %s', (component, root, mark) => {
	// From flex to block, Safari's engine kept a part as low as it had been squeezed, the actions over it.
	const rules = css(component);
	expect(rules).toContain(`${root}[open] { display: flex;`);
	// A column as it leaves too, when only its display is still that of `[open]`.
	const always = rules.split(` ${root} {`)[1].split('}')[0];
	expect(always).toContain('flex-direction: column;');
	const open = [...rules.matchAll(/([^{}]*)\{([^{}]*)\}/g)].filter(([, s]) => s.includes('[open]'));
	for (const [, , body] of open) expect(body).not.toContain('flex-direction');
	const low = [...rules.matchAll(/([^{}]*)\{([^{}]*)\}/g)].filter(([, selector]) =>
		selector.includes(`[${mark}]`)
	);
	for (const [, , body] of low) expect(body).not.toContain('display:');
	expect(
		low.some(
			([, selector, body]) => selector.includes('> :global(*)') && body.trim() === 'flex: none;'
		)
	).toBe(true);
});
