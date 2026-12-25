import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** The base styles as the app ships them, minified for the browsers it supports. */
async function shipped(): Promise<string> {
	const { targets } = JSON.parse(
		readFileSync(file('../../../apps/consumer/browser-support.json'), 'utf8')
	);
	const built = await build({
		configFile: false,
		logLevel: 'silent',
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
