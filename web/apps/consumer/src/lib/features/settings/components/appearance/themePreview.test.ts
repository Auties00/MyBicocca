import { readFileSync } from 'node:fs';
import { legacyStyles } from '@mybicocca/styles/legacyStyles';
import postcss from 'postcss';
import { expect, it } from 'vitest';

const source = readFileSync(new URL('./ThemePreview.svelte', import.meta.url), 'utf8');

/*
 * Chrome 91 to 104 and Safari 15 know no container units. Taken from the window, which holds three of
 * these pictures, every part came out three times too large: a circle over a cut number.
 */
it('the picture of a theme is drawn to its own width where container units are unknown', () => {
	expect(source).toContain("if (CSS.supports('width: 1cqi')) return;");
	expect(source).toContain("setProperty('--cqi', `${preview.clientWidth / 100}px`)");
	expect(source).toMatch(/class="preview"[^>]*\{@attach measured\}/);

	const css = /<style>([^]*)<\/style>/.exec(source)![1]!;
	let sizes = 0;
	postcss([legacyStyles()])
		.process(css, { from: undefined })
		.root.walkAtRules('supports', (rule) => {
			if (rule.params !== 'not (width: 1cqi)') return;
			rule.walkDecls(({ value }) => {
				sizes++;
				expect(value).toContain('var(--cqi, ');
				expect(value.replaceAll(/var\(--cqi, min\(1vw, [\d.]+px\)\)/g, '')).not.toMatch(/\dvw/);
			});
		});
	expect(sizes).toBeGreaterThan(50);
});
