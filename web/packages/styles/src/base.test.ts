import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { expect, it } from 'vitest';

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
