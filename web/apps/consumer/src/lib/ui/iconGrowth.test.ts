import postcss from 'postcss';
import { describe, expect, it } from 'vitest';
import { iconGrowth } from '@mybicocca/styles/iconGrowth';
import tokens from '@mybicocca/styles/tokens.css?inline';

const build = (css: string) =>
	postcss([iconGrowth()]).process(css, { from: undefined }).css.replaceAll(/\s+/g, ' ');
const sized = (value: string) => `inline-size: ${value}; block-size: ${value}`;
const grown = (size: number) => sized(`calc(${size}px * var(--icon-scale, 1))`);

describe('iconGrowth', () => {
	it("grows a component's icons, sized on the svg or on the class it gives them", () => {
		for (const icon of ['.fact.svelte-1a svg', '.row.svelte-1a > svg', '.row.svelte-1a .chevron'])
			expect(build(`${icon} { ${sized('18px')} }`)).toBe(`${icon} { ${grown(18)} }`);
		expect(build(`.a.svelte-1a svg, .b:where(.svelte-1a) svg { ${sized('16px')} }`)).toContain(
			grown(16)
		);
	});

	it('stops an icon short of the edges of its box', () => {
		const box = `.close.svelte-1a { ${sized('28px')} }`;
		expect(build(`${box} .close.svelte-1a svg { ${sized('18px')} }`)).toBe(
			`${box} .close.svelte-1a svg { ${sized('min(18px * var(--icon-scale, 1), 22px)')} }`
		);
	});

	it('leaves large icons, what is no icon and what is no square in px', () => {
		for (const css of [
			`.glyph.svelte-1a svg { ${sized('36px')} }`,
			`.dot.svelte-1a { ${sized('8px')} }`,
			`.chart.svelte-1a svg.svelte-1a { ${sized('16px')} }`,
			`.chip.svelte-1a svg { ${sized('var(--glyph)')} }`,
			'.flag.svelte-1a svg { inline-size: 20px; block-size: 14px }'
		])
			expect(build(css)).toBe(css);
	});
});

it('grows icons with enlarged text only, by half at most', () => {
	const scales: Record<string, string> = {};
	postcss.parse(tokens).walkDecls('--icon-scale', ({ parent, value }) => {
		scales[(parent as postcss.Rule).selector] = value;
	});
	expect(scales).toEqual({ ':root': '1', ':root[data-large-text]': 'min(var(--text-scale), 1.5)' });
});
