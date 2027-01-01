import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { outOfSight, syncViewportMetrics } from './viewport.ts';

/*
 * Firefox asks for the desktop site on a tablet: the page is laid out 980 px wide, and held upright the
 * tablet shows 600 of them at a scale of 1. A dialog in the middle of the page was cut off.
 */
afterEach(() => vi.unstubAllGlobals());

function browser(
	laidOut: number,
	view: object | null,
	asked = 'width=device-width, initial-scale=1'
) {
	const said = new Map<string, string>();
	const probe = { style: {}, isConnected: true, setAttribute() {}, remove() {} };
	vi.stubGlobal('HTMLElement', class {});
	vi.stubGlobal('window', { visualViewport: view, innerHeight: 1402, scrollY: 0 });
	vi.stubGlobal('document', {
		activeElement: null,
		querySelector: () => ({ content: asked }),
		documentElement: {
			clientWidth: laidOut,
			style: { setProperty: (name: string, value: string) => void said.set(name, value) }
		},
		body: { appendChild() {} },
		createElement: () => ({ ...probe, getBoundingClientRect: () => ({ height: 1402 }) })
	});
	return said;
}
const tablet = { width: 600, height: 880, offsetLeft: 380, offsetTop: 522, scale: 1 };

it('tells how much of a page wider than the screen is out of sight on each side', () => {
	const said = browser(980, tablet);
	syncViewportMetrics();
	expect([said.get('--vv-left'), said.get('--vv-right')]).toEqual(['380px', '0px']);
	// Moved with a finger, up and down nothing else.
	Object.assign(tablet, { offsetLeft: 120 });
	syncViewportMetrics();
	expect([said.get('--vv-left'), said.get('--vv-right')]).toEqual(['120px', '260px']);
	Object.assign(tablet, { offsetLeft: 380 });
});

it.each<[string, number, object | null, string?]>([
	['a page as wide as the screen', 390, { width: 390, offsetLeft: 0, scale: 1 }],
	['the room of a scrollbar', 1265, { width: 1250, offsetLeft: 0, scale: 1 }],
	['a zoom with two fingers', 375, { width: 150, offsetLeft: 90, scale: 2.5 }],
	['a zoom with two fingers in a wider page', 980, { width: 300, offsetLeft: 90, scale: 2 }],
	[
		'Firefox’s zoom for a field in a page fitted to a small phone',
		320,
		{ width: 209, offsetLeft: 74, scale: 0.688 },
		'width=320, initial-scale=0.45'
	],
	['a browser that says nothing', 980, null]
])('says nothing is, with %s', (_, laidOut, view, asked) => {
	browser(laidOut, view, asked);
	expect(outOfSight()).toEqual({ left: 0, right: 0 });
});

/* What stands in the middle, or at the right edge, does so in what is in sight. */
it.each([
	['./Dialog.svelte', '.dialog', 2],
	['./Overlay.svelte', '.wide-dialog', 2],
	['./Overlay.svelte', '.wide-side', 2],
	['../shell/CommandPalette.svelte', '.palette', 2],
	['../qr/QrScanner.svelte', '.scanner', 2],
	['./ToastHost.svelte', '.toaster', 1],
	['../features/appointments/components/QrViewer.svelte', '.viewer', 1],
	['../features/settings/components/security/AppLockGate.svelte', '.gate', 1]
])('in %s, %s keeps to it', (file, name, sides) => {
	const css = readFileSync(new URL(file, import.meta.url), 'utf8').replaceAll(/\/\*[^]*?\*\//g, '');
	const rules = css
		.split(`\t${name} {`)
		.slice(1)
		.map((rest) => rest.split('}')[0]);
	const [rule] = rules.filter((one) => one.includes('--vv-right'));
	expect(rule).toBeDefined();
	expect(rule.match(/--vv-right/g)).toHaveLength(sides);
	if (name !== '.wide-side') expect(rule.match(/--vv-left/g)).toHaveLength(sides);
});

/* As does what fills a phone's screen: of the page laid out 511 px wide on an unfolded foldable, 442 are in sight. */
it.each([
	['./Overlay.svelte', '.overlay'],
	['../shell/CommandPalette.svelte', '.palette'],
	['../qr/QrScanner.svelte', '.scanner'],
	['../features/auth/components/MoodleRemoteBrowser.svelte', '.remote-browser']
])('in %s, no layout of %s takes the whole width of a wider page', (file, name) => {
	const css = readFileSync(new URL(file, import.meta.url), 'utf8').replaceAll(/\/\*[^]*?\*\//g, '');
	const placed = css
		.split(`\t${name} {`)
		.slice(1)
		.map((rest) => rest.split('}')[0])
		.filter((rule) => /inset(-inline)?:/.test(rule));
	expect(placed.length).toBeGreaterThan(0);
	for (const rule of placed)
		for (const property of ['inset(?:-inline)?', 'inline-size']) {
			const [, value] = new RegExp(`\\s${property}:([^;]*);`).exec(rule)!;
			for (const side of ['--vv-left', '--vv-right']) expect(value, property).toContain(side);
		}
});

/* The lock itself covers the whole page, also what is out of sight: only what it asks for moves. */
it('the lock screen leaves no part of a wider page bare', () => {
	const css = readFileSync(
		new URL('../features/settings/components/security/AppLockGate.svelte', import.meta.url),
		'utf8'
	).replaceAll(/\/\*[^]*?\*\//g, '');
	const [rule] = css.split('\t.gate {')[1].split('}');
	for (const [name, value] of Object.entries({
		position: 'fixed',
		inset: '0',
		'inline-size': '100%',
		'block-size': '100%',
		margin: '0'
	}))
		expect(rule, name).toContain(`\t${name}: ${value};`);
});
