import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { describe, expect, it, vi } from 'vitest';
import { legacyStyles } from './legacyStyles.ts';

// Each test builds, and the build's tools alone can take 5 s to read from a slow disk.
vi.setConfig({ testTimeout: 60_000 });

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** The base styles as the app ships them, minified for the browsers it supports. */
async function shipped(): Promise<string> {
	const { targets } = JSON.parse(
		readFileSync(file('../../../apps/consumer/browser-support.json'), 'utf8')
	);
	const built = await build({
		configFile: false,
		logLevel: 'silent',
		css: { postcss: { plugins: [legacyStyles()] } },
		build: { write: false, target: targets, rolldownOptions: { input: file('./base.css') } }
	});
	const { output } = Array.isArray(built) ? built[0] : (built as Exclude<typeof built, unknown[]>);
	const css = output.find(({ fileName }) => fileName.endsWith('.css'));
	return css?.type === 'asset' ? String(css.source) : '';
}

describe('in a browser without :has()', () => {
	// Chrome before 105 and Firefox before 121 drop every rule that names it.
	const kept = async () =>
		[...(await shipped()).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
			.map(([, selector, body]) => ({ selector: selector.trim(), body }))
			.filter(({ selector }) => !selector.includes(':has('));

	it('keeps the tab bar’s room free of what is scrolled to', async () => {
		const room = (await kept())
			.filter(({ selector }) => /^html(\[data-tab-bar\])?$/.test(selector))
			.flatMap(({ body }) => [...body.matchAll(/scroll-padding-(?:block-end|bottom):([^;]+)/g)])
			.at(-1)?.[1];
		expect(room).toContain('--tabbar-h');
	});

	it('keeps the page behind a modal dialog still', async () => {
		const still = (await kept()).filter(({ body }) => body.includes('overflow:hidden'));
		expect(still.map(({ selector }) => selector)).toContain('html[data-modal-open]');
	});
});

it('leaves the size of texts to the page, on an iPhone on its side as in Firefox', async () => {
	const css = await shipped();
	const told = [...css.matchAll(/([\w-]*text-size-adjust):([^;}]+)/g)].map(([, name, value]) => ({
		name,
		value
	}));
	// Safari reads its own name only, Firefox both, the last of them winning.
	const last = (names: RegExp) => told.findLast(({ name }) => names.test(name))?.value;
	expect(last(/^-webkit-/)).toBe('100%');
	expect(last(/^-(webkit|moz)-/)).toBe('none');
});

it('breaks long words with a hyphen in a window as narrow as a phone zoomed to 300%, but no field', async () => {
	const css = await shipped();
	// As Chrome 91 and Safari 15.5 read a query, once more for browsers without layers.
	const narrow = [
		...css.matchAll(/@media \(max-width:\s*([\d.]+)px\)\s*\{((?:[^{}]*\{[^{}]*\})*)/g)
	].filter(([, , rules]) => rules.includes('hyphens'));
	expect(narrow.length).toBeGreaterThan(0);
	for (const [, width, rules] of narrow) {
		// Wider than any phone's third, narrower than a small phone.
		expect(Number(width)).toBeGreaterThan(430 / 3);
		expect(Number(width)).toBeLessThan(320);
		const said = (element: string) =>
			new RegExp(`(?:^|\\})\\s*${element}\\s*\\{([^}]*)`).exec(rules)?.[1].split(/;\s*/);
		// Safari before 17 knows only its own name of it.
		expect(said('html')).toEqual(['-webkit-hyphens:auto', 'hyphens:auto']);
		expect(said('input')).toEqual(['-webkit-hyphens:manual', 'hyphens:manual']);
	}
});

it('keeps a bracket, a quote or a full stop at the edge of a text inside its box', async () => {
	// Safari hangs them outside with this property, where a box that cuts what overflows cuts them off.
	expect(await shipped()).not.toContain('hanging-punctuation');
});
