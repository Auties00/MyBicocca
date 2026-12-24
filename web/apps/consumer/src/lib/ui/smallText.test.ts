import postcss, { type Rule } from 'postcss';
import { describe, expect, it } from 'vitest';
import base from '@mybicocca/styles/base.css?inline';
import { legible, smallText } from '@mybicocca/styles/smallText';
import tokens from '@mybicocca/styles/tokens.css?inline';

const build = (css: string) =>
	postcss([smallText()]).process(css, { from: undefined }).css.replaceAll(/\s+/g, ' ');

describe('smallText', () => {
	it('stops small sizes at 11px, or at their default where that is smaller', () => {
		expect(legible('600 0.75rem / 1.33 var(--font-ui)')).toBe(
			'600 max(11px, 0.75rem) / 1.33 var(--font-ui)'
		);
		expect(legible('0.65625rem')).toBe('max(10.5px, 0.65625rem)');
		expect(legible('min(0.5625rem, 12px)')).toBe('min(max(9px, 0.5625rem), 12px)');
	});

	it('leaves the sizes that stay legible, and those in other units', () => {
		for (const value of ['0.8125rem', '1rem', '400 1.0625rem / 1.4 a', '10px', '0.75em'])
			expect(legible(value)).toBe(value);
	});

	it('writes them for iOS alone, after the size every browser reads', () => {
		expect(build('.a { font-size: 0.75rem; margin: 0.5rem }')).toBe(
			'.a { font-size: 0.75rem; @supports (-webkit-touch-callout: none) { font-size: max(11px, 0.75rem) } margin: 0.5rem }'
		);
		expect(build(':root { --type-label: 500 0.75rem / 1 a }')).toContain(
			'--type-label: 500 max(11px, 0.75rem) / 1 a'
		);
		expect(build('.a { font: 500 0.75rem / 1 a }')).toBe(
			'.a { font: 500 0.75rem / 1 a; @supports (-webkit-touch-callout: none) { font: 500 max(11px, 0.75rem) / 1 a } }'
		);
	});
});

describe("the app's styles, as its build writes them", () => {
	it('stop the small type at 11px on iOS', () => {
		const label = new Set<string>();
		postcss.parse(tokens).walkAtRules('supports', (rule) => {
			if (rule.params !== '(-webkit-touch-callout: none)') return;
			rule.walkDecls('--type-label', ({ value }) => void label.add(value));
		});
		expect([...label]).toEqual([expect.stringContaining('max(11px, ')]);
	});

	/** The sizes `base.css` holds a field of each kind and a paragraph to, whatever their own styles. */
	const held = (html: string) => {
		const { body } = new DOMParser().parseFromString(
			`${html}<body><input><textarea></textarea><select></select><div contenteditable></div><p></p></body></html>`,
			'text/html'
		);
		const sizes = [...body.children].map(() => '');
		postcss.parse(base).walkDecls('font-size', ({ important, parent, value }) => {
			if (!important) return;
			[...body.children].forEach((element, index) => {
				if (element.matches((parent as Rule).selector)) sizes[index] = value;
			});
		});
		return sizes;
	};
	// Outside the test: the first parse loads linkedom, which a busy disk makes slow.
	const [small, usual] = [held('<html data-small-text>'), held('<html>')];

	it('keep a field at 16px in small text, under which iOS zooms the page in on it', () => {
		expect(small).toEqual(['16px', '16px', '16px', '16px', '']);
		expect(usual).toEqual(['', '', '', '', '']);
	});
});
