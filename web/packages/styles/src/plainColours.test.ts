import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import postcss, { type AtRule, type Rule } from 'postcss';
import { describe, expect, it, vi } from 'vitest';
import { legacyStyles, plainColours, WITHOUT_OKLCH } from './legacyStyles.ts';

// Reading every style sheet can take 5 s from a slow disk.
vi.setConfig({ testTimeout: 60_000 });

const web = fileURLToPath(new URL('../../../', import.meta.url));

const drawn = (css: string) => {
	const found: string[] = [];
	postcss([legacyStyles()])
		.process(css, { from: undefined })
		.root.walkAtRules('supports', (rule) => {
			if (rule.params === WITHOUT_OKLCH) found.push(rule.nodes!.map(String).join('; '));
		});
	return found;
};

/** What is left of a value once each colour the build makes plain is. */
const left = (value: string) =>
	plainColours(value.replaceAll(/oklch\(from [^/]* l c h \/ 0\)/g, ''));

describe('plainColours', () => {
	it('gives a colour written in numbers its own sRGB', () => {
		expect(plainColours('oklch(100% 0 0)')).toBe('rgb(255, 255, 255)');
		expect(plainColours('0 1px light-dark(oklch(100% 0 0 / 0.16), oklch(0% 0 0 / 20%))')).toBe(
			'0 1px light-dark(rgba(255, 255, 255, 0.16), rgba(0, 0, 0, 20%))'
		);
		// Pure sRGB red.
		expect(plainColours('oklch(0.62796 0.25768 29.234)')).toBe('rgb(255, 0, 0)');
	});

	it('keeps the hue and the strength a var() gives', () => {
		expect(plainColours('oklch(54% 0.15 var(--hue))')).toMatch(
			/^hsl\(calc\(var\(--hue\) - 30\), \d+%, \d+%\)$/
		);
		expect(plainColours('oklch(93% calc(var(--c, 0.1) * 0.4) calc(var(--h) + 4))')).toMatch(
			/^hsl\(calc\(\(var\(--h\) \+ 4\) - 30\), calc\(var\(--c, 0\.1\) \* 0\.4 \* \d+%\), \d+%\)$/
		);
		expect(plainColours('oklch(86% calc(var(--c) * 0.6 + 0.04) 30 / 0.5)')).toMatch(
			/^hsla\(calc\(30 - 30\), calc\(\(var\(--c\) \* 0\.6 \+ 0\.04\) \* \d+%\), \d+%, 0\.5\)$/
		);
	});

	it('takes a var() for a chroma, whatever it is multiplied by', () => {
		// As strong as the colour it stands for at a chroma of 0.1: not a grey.
		for (const [factor, lightness] of [
			[0.4, 93],
			[0.25, 95.5],
			[0.3, 26]
		]) {
			const value = `oklch(${lightness}% calc(var(--c) * ${factor}) var(--h))`;
			const plain = `oklch(${lightness}% ${Number((0.1 * factor).toFixed(3))} var(--h))`;
			const [, strength, light] = /\* (\d+)%\), (\d+)%\)$/.exec(plainColours(value))!;
			const [, saturation, asked] = /, (\d+)%, (\d+)%\)$/.exec(plainColours(plain))!;
			expect(light).toBe(asked);
			expect(Math.abs(Number(strength) * 0.1 * factor - Number(saturation))).toBeLessThan(1);
		}
	});

	it('leaves what it cannot know', () => {
		for (const value of [
			'oklch(var(--l) 0.1 10)',
			'oklch(50% calc(var(--c) / 2) 10)',
			'oklch(50% calc(var(--c) - 0.02) 10)',
			'oklch(from var(--bg) l c h / 0)',
			'red'
		])
			expect(plainColours(value)).toBe(value);
	});
});

describe('oklch() where it is unknown', () => {
	it('gets a plain colour if it would only be refused in use', () => {
		expect(drawn('.a { color: oklch(36% 0.1 var(--h)) }')).toHaveLength(1);
		expect(drawn('.a { box-shadow: 0 0 1px light-dark(oklch(0% 0 0), red) }')).toEqual([
			'box-shadow: 0 0 1px light-dark(rgb(0, 0, 0), red)'
		]);
		// The declaration before it holds, or the build's own.
		expect(drawn('.a { color: oklch(36% 0.1 20) }')).toEqual([]);
	});

	it('keeps the colour the style sheet gives itself', () => {
		const own = `@supports ${WITHOUT_OKLCH} { .a { --x: red } }`;
		expect(drawn(`.a { --x: oklch(36% 0.1 var(--h)) } ${own}`)).toEqual(['.a { --x: red }']);
	});

	it('draws a colour made invisible from another as transparent', () => {
		const css = '.a { background: linear-gradient(red, oklch(from var(--b, var(--c)) l c h / 0)) }';
		const built = postcss([legacyStyles()]).process(css, { from: undefined }).css;
		expect(built.replaceAll(/\s+/g, ' ')).toContain(
			'@supports not (color: oklch(from red l c h / 0)) { background: linear-gradient(red, transparent)'
		);
	});

	it('leaves no colour of the app without one', () => {
		const files = ['apps/consumer/src/**/*.{svelte,css}', 'packages/*/src/**/*.{svelte,css}'];
		const missing: string[] = [];
		let seen = 0;
		for (const path of files.flatMap((pattern) => globSync(pattern, { cwd: web }))) {
			const text = readFileSync(web + path, 'utf8');
			if (!text.includes('oklch(')) continue;
			seen++;
			const css = path.endsWith('.css')
				? text
				: (/<style[^>]*>([\s\S]*?)<\/style>/.exec(text)?.[1] ?? '');
			const root = postcss.parse(css);
			// What the style sheet gives itself, by selector and property.
			const own = new Set<string>();
			root.walkAtRules('supports', (rule: AtRule) => {
				if (rule.params !== WITHOUT_OKLCH) return;
				rule.walkDecls(({ prop, parent }) => {
					for (const selector of (parent as Rule).selectors) own.add(`${selector} ${prop}`);
				});
			});
			root.walkDecls(({ prop, value, parent }) => {
				if (!/\bvar\(/.test(value) || !left(value).includes('oklch(')) return;
				const { selectors } = parent as Rule;
				if (!selectors.every((selector) => own.has(`${selector} ${prop}`)))
					missing.push(`${path}: ${selectors.join(', ')} { ${prop}: ${value} }`);
			});
		}
		expect(seen).toBeGreaterThan(20);
		expect(missing).toEqual([]);
	});
});
