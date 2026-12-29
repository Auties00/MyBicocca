import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseHTML } from 'linkedom';
import { flushSync, mount, tick, unmount } from 'svelte';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

const app = vi.hoisted(() => ({ lock: {} as unknown }));
vi.mock('../../lock/appLock.svelte.ts', () => ({
	get appLock() {
		return app.lock;
	}
}));
vi.mock('#lib/data/session.svelte.ts', () => ({ session: { activeId: 'giulia' } }));
vi.mock('#lib/ui/tabWrap.ts', () => ({ keepTabInside: () => () => {} }));
vi.mock('$app/state', () => ({
	navigating: { to: null },
	page: { url: new URL('https://app.test/') }
}));
vi.mock('./LockScreen.svelte', () => ({ default: () => {} }));

/* The app as it stands: the page, a dialog and a menu open in it, a message, all beside the gate. */
const PAGE = `<!doctype html><html><head></head><body><div id="app">
	<div id="shell"><h1 id="fee">Prima rata 156,00 €</h1><dialog id="pay" open>Paga con pagoPA</dialog></div>
	<button id="account" aria-controls="menu">GR</button>
	<div id="menu" popover="auto"><a id="settings">Impostazioni</a></div>
	<div id="toaster" popover="manual">Copiato</div>
</div><div id="late">Aggiunto dopo</div></body></html>`;

/** The gate's rules for paper: the selectors whose elements a print leaves out. */
const source = readFileSync(join(import.meta.dirname, 'AppLockGate.svelte'), 'utf8');
const print = source.slice(source.indexOf('@media print'));
const left = [...print.matchAll(/:global\((.+)\)\s*\{\s*display: none !important;/g)].map(
	([, selector]) => selector
);

let page: Document;
let focused: Element | null = null;
let menuClosed = true;
const takesFocus = (element: Element) => (focused = element);
let lock: { locked: boolean; watch: () => () => void };
let shown: object;

/** The ids of what a print lays out. */
const onPaper = () =>
	[...page.querySelectorAll('[id], dialog')]
		.filter((element) => {
			for (let at: Element | null = element; at; at = at.parentElement)
				if (left.some((selector) => at!.matches(selector))) return false;
			return true;
		})
		.map((element) => element.id || element.className.split(' ')[0]);

beforeAll(async () => {
	const dom = parseHTML(PAGE);
	page = dom.document as unknown as Document;
	/* Svelte takes these two from the prototype, where linkedom has others than its elements use. */
	class PageNode {
		static [Symbol.hasInstance](value: unknown) {
			return value instanceof dom.Node;
		}
		get firstChild(): unknown {
			return (this as unknown as PageNode).firstChild;
		}
		get nextSibling(): unknown {
			return (this as unknown as PageNode).nextSibling;
		}
	}
	class Observer {
		observe() {}
		disconnect() {}
	}
	Object.defineProperty(page, 'activeElement', { get: () => focused ?? page.body });
	Object.assign(dom.HTMLElement.prototype, {
		showModal(this: { open: boolean }) {
			this.open = true;
		},
		/* As the lock comes the browser closes the menu, unless it leaves that to the app. */
		getClientRects(this: Element) {
			return menuClosed && this.closest('#menu') ? [] : [{}];
		},
		focus(this: Element) {
			takesFocus(this);
		},
		close(this: { open: boolean } & EventTarget) {
			this.open = false;
			this.dispatchEvent(new dom.Event('close'));
		}
	});
	const globals = {
		window: dom,
		document: page,
		Node: PageNode,
		Element: dom.Element,
		HTMLElement: dom.HTMLElement,
		CSS: { escape: String },
		HTMLMediaElement: class {},
		Text: dom.Text,
		Comment: dom.Comment,
		MutationObserver: Observer,
		requestAnimationFrame: () => 1
	};
	for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
	const state = $state({ locked: false, watch: () => () => {} });
	app.lock = lock = state;
	/* Svelte looks for the page as it loads. */
	const { default: AppLockGate } = await import('./AppLockGate.svelte');
	shown = mount(AppLockGate, { target: page.getElementById('app')! });
	flushSync();
}, 60_000);
afterAll(async () => {
	await unmount(shown);
	vi.unstubAllGlobals();
});

async function change(locked: boolean) {
	lock.locked = locked;
	flushSync();
	await tick();
	await tick();
}

it('a print holds nothing of the page behind the lock, dialogs and menus included, until the PIN', async () => {
	const all = 'account app fee gate late menu pay settings shell toaster'.split(' ');
	expect(onPaper().sort()).toEqual(all);
	await change(true);
	expect(page.querySelector<HTMLDialogElement>('.gate')!.open).toBe(true);
	expect(onPaper().sort()).toEqual(['app', 'gate']);
	await change(false);
	expect(onPaper().sort()).toEqual(all);
});

it.each([
	['a menu, closed by the lock', 'settings', 'account'],
	['a menu still open', 'settings', 'settings'],
	['the page', 'account', 'account']
])('after the PIN the focus is on what it was on, or opened it: %s', async (menu, had, gets) => {
	menuClosed = menu !== 'a menu still open';
	const before = page.getElementById(had);
	focused = before;
	await change(true);
	focused = page.querySelector('.gate');
	expect(focused).not.toBe(before);
	await change(false);
	expect((focused as Element | null)?.id).toBe(gets);
	focused = null;
});
