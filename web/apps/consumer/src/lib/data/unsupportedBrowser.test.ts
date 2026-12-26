/*
 * app.html's notice for a browser too old for the app: its first script, run as written in a context
 * of its own, against the features it tries; and its words, which must be the catalogue's.
 */
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const APP_HTML = readFileSync(new URL('../../app.html', import.meta.url), 'utf8');
const GATE = [...APP_HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)]
	.map((m) => m[1]!)
	.find((script) => script.includes('__mybicoccaUnsupported = true'))!;
const catalogue = (locale: string) =>
	JSON.parse(readFileSync(new URL(`../../../messages/${locale}/ui.json`, import.meta.url), 'utf8'))
		.ui_unsupported_browser as string;

interface Browser {
	modules?: boolean;
	dialog?: boolean;
	replaceAll?: boolean;
}

/** One document of a browser that has the features given (all by default), after the script ran. */
function run(browser: Browser = {}) {
	const { modules = true, dialog = true, replaceAll = true } = browser;
	const listeners: Record<string, () => void> = {};
	const root = { className: '' };
	const added: unknown[] = [];
	const words = {
		content: { cloneNode: (deep: boolean) => (deep ? { notice: true } : undefined) }
	};
	const notice = {
		get hidden() {
			return !added.some((node) => (node as { notice?: boolean })?.notice);
		}
	};
	const win: Record<string, unknown> = {
		document: {
			documentElement: root,
			createElement: () => (modules ? { noModule: false } : {}),
			addEventListener: (type: string, run: () => void) => (listeners[type] = run),
			getElementById: (id: string) => (id === 'unsupported-notice' ? words : null),
			body: { appendChild: (node: unknown) => added.push(node) }
		}
	};
	if (dialog) win.HTMLDialogElement = function HTMLDialogElement() {};
	win.window = win;
	createContext(win);
	// The context's own built-ins, as old as the browser asked for.
	if (!replaceAll) runInContext('delete String.prototype.replaceAll', win);
	runInContext(GATE, win);
	listeners.DOMContentLoaded?.();
	return { root, notice, flagged: win.__mybicoccaUnsupported === true };
}

describe('the notice for a browser too old for the app', () => {
	it('never shows in a browser with what the code needs', () => {
		const { root, notice, flagged } = run();
		expect(flagged).toBe(false);
		expect(root.className).toBe('');
		expect(notice.hidden).toBe(true);
	});

	it.each([
		['no module scripts', { modules: false }],
		['no <dialog> (Firefox before 98, Safari before 15.4)', { dialog: false }],
		['no replaceAll (Chrome before 85, as Chrome 69 of Android 9)', { replaceAll: false }]
	] as const)('shows, alone, where there are %s', (_name, browser) => {
		const { root, notice, flagged } = run(browser);
		expect(flagged).toBe(true);
		expect(root.className).toContain('unsupported');
		expect(notice.hidden).toBe(false);
	});

	it('says the catalogue\u2019s words, as the owner approved them: Italian, then English, each marked', () => {
		expect(APP_HTML).toMatch(
			/<template id="unsupported-notice">\s*<div id="unsupported" role="alert">\s*<div>\s*<p lang="it">[^<]+<\/p>\s*<p lang="en">[^<]+<\/p>\s*<\/div>\s*<\/div>\s*<\/template>/
		);
		const said = (lang: string) =>
			new RegExp(`<div id="unsupported"[\\s\\S]*?<p lang="${lang}">([\\s\\S]*?)</p>`)
				.exec(APP_HTML)![1]!
				.replace(/\s+/g, ' ')
				.trim();
		expect(said('it')).toBe(catalogue('it'));
		expect(said('en')).toBe(catalogue('en'));
		expect(catalogue('it')).toBe(
			'Questo browser è troppo vecchio per MyBicocca. Aggiornalo (su iPhone e iPad: aggiorna iOS) o apri MyBicocca con un browser recente.'
		);
		expect(catalogue('en')).toBe(
			'This browser is too old for MyBicocca. Update it (on iPhone and iPad, update iOS) or open MyBicocca in a recent browser.'
		);
	});

	it('keeps the start guard from reloading or speaking over it', () => {
		expect(APP_HTML).toMatch(
			/if \(window\.__mybicoccaStarted \|\| window\.__mybicoccaUnsupported\) return;/
		);
	});
});

describe('the page for a browser with JavaScript off', () => {
	const PAGE = /<noscript>([\s\S]*?)<\/noscript>/;
	const text = (html: string) =>
		html
			.replace(/<(style|title|svg)[\s\S]*?<\/\1>/g, '')
			.replace(/<[^>]+>/g, '')
			.replace(/\s+/g, ' ')
			.trim();

	it('says the words the owner approved: Italian, then English, marked as such', () => {
		const [italian, english] = PAGE.exec(APP_HTML)![1]!.split('<section lang="en">');
		expect(text(italian!)).toBe(
			'MyBicocca JavaScript è disattivato MyBicocca ha bisogno di JavaScript. Attivalo nelle impostazioni del browser e ricarica la pagina. Ricarica la pagina'
		);
		expect(text(english!)).toBe(
			"JavaScript is turned off MyBicocca needs JavaScript. Turn it on in your browser's settings and reload the page."
		);
	});

	it('stands nowhere else, where a page with JavaScript on would show it', () => {
		expect(APP_HTML.match(/<noscript>/g)).toHaveLength(1);
		expect(APP_HTML.replace(PAGE, '')).not.toContain('disattivato');
	});
});
