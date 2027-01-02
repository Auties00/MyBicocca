import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { describe, expect, it, vi } from 'vitest';
import { bareLayers } from './bareLayers.ts';
import { legacyStyles } from './legacyStyles.ts';

// Each test builds, and the build's tools alone can take 5 s to read from a slow disk.
vi.setConfig({ testTimeout: 60_000 });

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** The style sheet at `input` as the app ships it, minified; `css` is served at /made.css. */
async function shipped(input: string, css = ''): Promise<string> {
	const { targets } = JSON.parse(
		readFileSync(file('../../../apps/consumer/browser-support.json'), 'utf8')
	);
	const made = {
		name: 'made',
		resolveId: (id: string) => (id === '/made.css' ? id : undefined),
		load: (id: string) => (id === '/made.css' ? css : undefined)
	};
	const built = await build({
		configFile: false,
		logLevel: 'silent',
		css: { postcss: { plugins: [legacyStyles()] } },
		plugins: [made, bareLayers()],
		build: { write: false, target: targets, rolldownOptions: { input } }
	});
	const { output } = Array.isArray(built) ? built[0] : (built as Exclude<typeof built, unknown[]>);
	const sheet = output.find(({ fileName }) => fileName.endsWith('.css'));
	return sheet?.type === 'asset' ? String(sheet.source) : '';
}

describe('bareLayers', () => {
	it('lets the app’s own styles pass, their layers in the order index.css gives', async () => {
		const css = await shipped(file('./index.css'));
		const layers = [...css.matchAll(/@layer ([\w-]+)\{/g)].map(([, name]) => name);
		expect([...new Set(layers)]).toEqual(['reset', 'tokens', 'base', 'utilities']);
	});

	it.each([
		['one name', '@layer one; a { color: red }', '@layer one'],
		['several names', '@layer one, two; a { color: red }', '@layer one,two'],
		['a name beside filled ones', '@layer one, two; @layer one { a { color: red } }', '@layer two'],
		['a line inside a query', '@media print { @layer one; } a { color: red }', '@layer one']
	])('stops a build that keeps %s without rules', async (_, css, line) => {
		await expect(shipped('/made.css', css)).rejects.toThrow(line);
	});

	it('lets a filled layer pass', async () => {
		expect(await shipped('/made.css', '@layer one { a { color: red } }')).toContain('@layer one{');
	});
});
