import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import postcss, { type AtRule } from 'postcss';
import { build } from 'vite';
import { describe, expect, it, vi } from 'vitest';
import { legacyStyles } from './legacyStyles.ts';

// The build's tools alone can take 5 s to read from a slow disk.
vi.setConfig({ testTimeout: 60_000 });

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** The tokens as the app ships them, minified for the browsers it supports. */
async function shipped(): Promise<string> {
	const { targets } = JSON.parse(
		readFileSync(file('../../../apps/consumer/browser-support.json'), 'utf8')
	);
	const built = await build({
		configFile: false,
		logLevel: 'silent',
		css: { postcss: { plugins: [legacyStyles()] } },
		build: { write: false, target: targets, rolldownOptions: { input: file('./tokens.css') } }
	});
	const { output } = Array.isArray(built) ? built[0] : (built as Exclude<typeof built, unknown[]>);
	const css = output.find(({ fileName }) => fileName.endsWith('.css'));
	return css?.type === 'asset' ? String(css.source) : '';
}

interface Browser {
	/** linear() as a timing function: Chrome 113, Firefox 112, Safari 17.2. */
	linear: boolean;
	/** Cascade layers: Chrome 99. */
	layers: boolean;
	/** The person asks for less motion. */
	reduced?: boolean;
	/** Firefox. */
	gecko?: boolean;
	/** How the app is shown: in a tab, full screen, installed. */
	shown?: 'browser' | 'fullscreen' | 'standalone';
}

/** The value a token ends up with on the page: the last one among the rules that apply. */
function valueOf(
	css: string,
	token: string,
	{ linear, layers, reduced = false, gecko = false, shown = 'browser' }: Browser
) {
	const holds = ({ name, params }: AtRule) => {
		if (name === 'layer') return layers;
		if (params.includes('revert-layer')) return !layers;
		if (params.includes('linear(')) return linear;
		if (params.includes('-moz-appearance')) return gecko;
		if (params.includes('display-mode')) return params.includes(shown);
		return params.includes('prefers-reduced-motion') && reduced;
	};
	let value: string | undefined;
	postcss.parse(css).walkDecls(token, (declaration) => {
		for (let up = declaration.parent; up; up = up.parent as typeof up)
			if (up.type === 'atrule' && !holds(up as AtRule)) return;
		value = declaration.value;
	});
	return value;
}

describe("the room kept for the system's bar", () => {
	it('is none in a Firefox tab, which ends above that bar, and what the browser tells elsewhere', async () => {
		const css = await shipped();
		const kept = (browser: Partial<Browser>) =>
			valueOf(css, '--safe-bottom', { linear: true, layers: true, ...browser });
		const told = /^env\(safe-area-inset-bottom, ?0px\)$/;
		expect(kept({ gecko: true })).toBe('0px');
		expect(kept({ gecko: true, shown: 'fullscreen' })).toMatch(told);
		expect(kept({ gecko: true, shown: 'standalone' })).toMatch(told);
		expect(kept({})).toMatch(told);
	});
});

describe('the springs', () => {
	const springs = ['--spring-standard', '--spring-pop'];

	it('are plain curves where linear() is unknown, with cascade layers or without', async () => {
		const css = await shipped();
		for (const spring of springs) {
			const plain = valueOf(css, spring, { linear: false, layers: true });
			expect(plain).toMatch(/^cubic-bezier\(/);
			expect(valueOf(css, spring, { linear: false, layers: false })).toBe(plain);
			expect(valueOf(css, spring, { linear: true, layers: true })).toMatch(/^linear\(/);
		}
	});

	it('give way to the calm curve where less motion is asked for', async () => {
		const css = await shipped();
		for (const spring of springs)
			for (const linear of [true, false])
				for (const layers of linear ? [true] : [true, false])
					expect(valueOf(css, spring, { linear, layers, reduced: true })).toMatch(
						/^cubic-bezier\(0?\.25, ?1, ?0?\.5, ?1\)$/
					);
	});
});
