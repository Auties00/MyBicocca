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
	/** oklch() at all: Chrome 111, Firefox 113, Safari 15.4. */
	oklch: boolean;
	/** oklch() in an outline: the same, but Safari 16.4. */
	outline: boolean;
	/** Cascade layers: Chrome 99, Firefox 97, Safari 15.4. */
	layers: boolean;
}

const OLD_CHROME: Browser = { oklch: false, outline: false, layers: false };
const OLD_SAFARI: Browser = { oklch: true, outline: false, layers: true };
const CURRENT: Browser = { oklch: true, outline: true, layers: true };

/** What a token is given on `selector`: by the last of the rules that apply, those in a layer first. */
function given(css: string, token: string, selector: string, browser: Browser) {
	const holds = ({ name, params }: AtRule) => {
		if (name === 'layer') return browser.layers;
		if (params.includes('revert-layer')) return !browser.layers;
		if (params.includes('outline-color:')) return !browser.outline;
		if (params.includes('oklch(')) return !browser.oklch;
		return false;
	};
	const found: Record<'layered' | 'plain', string | undefined> = {
		layered: undefined,
		plain: undefined
	};
	postcss.parse(css).walkRules((rule) => {
		if (!rule.selectors.includes(selector)) return;
		let layered = false;
		for (let up = rule.parent; up; up = up.parent as typeof up) {
			if (up.type !== 'atrule') continue;
			if (!holds(up as AtRule)) return;
			layered ||= (up as AtRule).name === 'layer';
		}
		rule.walkDecls(token, ({ value }) => void (found[layered ? 'layered' : 'plain'] = value));
	});
	return found.plain ?? found.layered;
}

describe('the focus ring', () => {
	const colour = /^#[\da-f]{6}$/;

	it('is a plain colour in every palette where an outline cannot be oklch()', async () => {
		const css = await shipped();
		for (const browser of [OLD_SAFARI, OLD_CHROME]) {
			// On what is themed or tinted apart as well: a custom property resolves where it is declared.
			for (const place of [':root', '[data-theme]', '[data-palette]'])
				expect(given(css, '--focus', place, browser)).toMatch(
					/^var\(--lightningcss-light, ?var\(--fb-focus-light\)\) ?var\(--lightningcss-dark, ?var\(--fb-focus-dark\)\)$/
				);
			for (const palette of [':root', '[data-palette=oceano]', '[data-palette=bosco]'])
				for (const scheme of ['light', 'dark'])
					expect(given(css, `--fb-focus-${scheme}`, palette, browser)).toMatch(colour);
		}
	});

	it('is the palette’s own colour elsewhere', async () => {
		const css = await shipped();
		expect(given(css, '--focus', ':root', CURRENT)).toContain('var(--c9)');
		expect(given(css, '--fb-focus-light', ':root', CURRENT)).toBeUndefined();
	});
});
