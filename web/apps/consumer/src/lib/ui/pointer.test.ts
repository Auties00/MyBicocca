import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createContext, runInContext } from 'node:vm';
import { afterEach, expect, it, vi } from 'vitest';
import { byFinger, byMouse } from './pointer.ts';

const source = fileURLToPath(new URL('../../', import.meta.url));
const APP = readFileSync(source + 'app.html', 'utf8');
/** The part of app.html that says what the page is used by, as written there. */
const SCRIPT = /\/\* What the page is used by[^]*?\*\/\s*(try \{[^]*?\} catch \(e\) \{\})/.exec(
	APP
)![1];

interface Browser {
	/** What holds of `(pointer: …)`. */
	pointer: 'coarse' | 'fine' | 'none';
	/** Whether any pointer is a finger's, where the main one is not. */
	anyFinger?: boolean;
	/** How many fingers the screen takes. */
	touches?: number;
	vendor?: string;
	/** Only the browsers of phones and tablets have it. */
	orientation?: number;
}

/** One page load: the marks on the root, and what a change of the pointer makes of them. */
function open(browser: Browser) {
	const now = { ...browser };
	const dataset: Record<string, string> = {};
	const marks = new Set<string>();
	const heard: { query: string; run: () => void }[] = [];
	const holds = (query: string) =>
		query === `(pointer: ${now.pointer})` ||
		(query === '(any-pointer: coarse)' && (now.pointer === 'coarse' || now.anyFinger === true));
	const root = {
		dataset,
		toggleAttribute: (name: string, on: boolean) => void (on ? marks.add(name) : marks.delete(name))
	};
	const matchMedia = (query: string) => ({
		get matches() {
			return holds(query);
		},
		addEventListener: (_: string, run: () => void) => void heard.push({ query, run })
	});
	runInContext(
		SCRIPT,
		createContext({
			document: { documentElement: root },
			window: { orientation: now.orientation },
			navigator: { vendor: now.vendor ?? 'Google Inc.', maxTouchPoints: now.touches ?? 0 },
			matchMedia
		})
	);
	return {
		marks,
		used: () => dataset.pointer,
		becomes(change: Pick<Browser, 'pointer' | 'anyFinger'>) {
			/* A browser tells only those whose answer is another now. */
			const before = heard.map(({ query }) => holds(query));
			Object.assign(now, change);
			heard.forEach(({ query, run }, i) => void (holds(query) !== before[i] && run()));
		}
	};
}

it.each<[string, Browser, string | undefined]>([
	['a phone', { pointer: 'coarse', orientation: 0, touches: 5 }, 'coarse'],
	['a computer', { pointer: 'fine' }, 'fine'],
	['Firefox on a computer', { pointer: 'fine', vendor: '' }, 'fine'],
	['a laptop with a touch screen', { pointer: 'fine', anyFinger: true, touches: 10 }, 'fine'],
	['a laptop whose touch screen is denied', { pointer: 'fine', touches: 10 }, 'fine'],
	[
		'Chrome on a tablet with a mouse',
		{ pointer: 'fine', anyFinger: true, orientation: 0, touches: 5 },
		'fine'
	],
	[
		'an iPad with a mouse',
		{
			pointer: 'fine',
			anyFinger: true,
			vendor: 'Apple Computer, Inc.',
			orientation: 0,
			touches: 5
		},
		'fine'
	],
	['a television with a remote control', { pointer: 'none', orientation: 0 }, undefined],
	['a screen with no pointer', { pointer: 'none' }, undefined],
	[
		'Chrome 91 on a tablet that reads a pen',
		{ pointer: 'fine', orientation: 0, touches: 5 },
		'coarse'
	],
	[
		'Firefox on a tablet that reads a pen',
		{ pointer: 'fine', vendor: '', orientation: 0, touches: 5 },
		'coarse'
	],
	[
		'Firefox on a tablet whose pen comes first',
		{ pointer: 'fine', anyFinger: true, vendor: '', orientation: 0, touches: 5 },
		'coarse'
	],
	['Firefox on a phone', { pointer: 'coarse', vendor: '', orientation: 90, touches: 5 }, 'coarse']
])('says before the first paint what %s is used by', (_, browser, used) => {
	const page = open(browser);
	expect(page.used()).toBe(used);
	expect(page.marks.has('data-firefox-android')).toBe(
		browser.vendor === '' && browser.orientation !== undefined
	);
});

it('follows a keyboard put on a tablet and taken off', () => {
	const page = open({ pointer: 'coarse' });
	page.becomes({ pointer: 'fine' });
	expect(page.used()).toBe('fine');
	page.becomes({ pointer: 'none' });
	expect(page.used()).toBeUndefined();
	page.becomes({ pointer: 'coarse' });
	expect(page.used()).toBe('coarse');
});

it('follows its main pointer where the finger stays as a second one', () => {
	const page = open({ pointer: 'coarse', anyFinger: true });
	page.becomes({ pointer: 'none', anyFinger: true });
	expect(page.used()).toBeUndefined();
});

it('follows a touch screen the browser comes to deny, its main pointer the same', () => {
	const page = open({ pointer: 'fine', anyFinger: true, orientation: 0, touches: 5 });
	expect(page.used()).toBe('fine');
	page.becomes({ pointer: 'fine', anyFinger: false });
	expect(page.used()).toBe('coarse');
	page.becomes({ pointer: 'fine', anyFinger: true });
	expect(page.used()).toBe('fine');
});

it('stands in the script of the head, which runs before the page is drawn', () => {
	expect(APP.indexOf(SCRIPT)).toBeLessThan(APP.indexOf('%sveltekit.head%'));
});

afterEach(() => vi.unstubAllGlobals());

it('tells the components what the styles read', () => {
	const marked = (pointer?: string) => {
		vi.stubGlobal('document', { documentElement: { dataset: { pointer } } });
		return [byFinger(), byMouse()];
	};
	expect(marked('coarse')).toEqual([true, false]);
	expect(marked('fine')).toEqual([false, true]);
	expect(marked()).toEqual([false, false]);
	vi.unstubAllGlobals();
	expect([byFinger(), byMouse()]).toEqual([false, false]);
});

it('is the only one the app asks', () => {
	const files = globSync('**/*.{svelte,ts,css}', { cwd: source }).filter(
		(file) => !file.endsWith('.test.ts')
	);
	expect(files.length).toBeGreaterThan(500);
	const asks: string[] = [];
	const marks = new Set<string>();
	for (const file of files) {
		const text = readFileSync(source + file, 'utf8');
		if (/\(pointer: ?(?:fine|coarse)\)/.test(text)) asks.push(file);
		for (const [mark] of text.matchAll(/\[data-pointer[^\]]*\]/g)) marks.add(mark);
	}
	expect(asks).toEqual([]);
	// A misspelt mark would never hold.
	expect([...marks].sort()).toEqual(["[data-pointer='coarse']", "[data-pointer='fine']"]);
});

it('gives a finger the larger controls, also where the browser tells of a mouse', () => {
	const tokens = readFileSync(source + '../../../packages/styles/src/tokens.css', 'utf8');
	expect(tokens).toMatch(
		/@media \(pointer: fine\) \{\s*:root:where\(:not\(\[data-pointer='coarse'\]\)\) \{\s*--control-h: 36px;/
	);
});
