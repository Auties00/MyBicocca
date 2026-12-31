import { parseHTML } from 'linkedom';
import { createRawSnippet, flushSync, mount, tick, unmount } from 'svelte';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';

vi.mock('./modal.svelte.ts', () => ({ modal: () => () => {} }));
vi.mock('./media.ts', () => ({ compact: { current: false } }));
vi.mock('./noticeInSight.ts', () => ({ noticeInSight: () => {} }));
vi.mock('./fieldInSight.ts', () => ({ keepFieldInSight: () => () => {} }));
/** What each scrolling part is told by scrollStop, as its content no longer fits or fits again. */
const told = vi.hoisted(() => new Map<Element, (scrolling: boolean) => void>());
vi.mock('./scrollStop.ts', () => ({
	scrollStop: (_label: unknown, onscrolls: (scrolling: boolean) => void) => (area: Element) => {
		told.set(area, onscrolls);
	}
}));

let page: Document;
let shown: object | undefined;
let Overlay: (typeof import('./Overlay.svelte'))['default'];

/** A page Svelte can build the sheet in: linkedom, and what of a browser it has not (as for Dialog). */
beforeAll(async () => {
	const dom = parseHTML('<!doctype html><html><head></head><body></body></html>');
	page = dom.document as unknown as Document;
	Object.assign(dom, { innerHeight: 800, innerWidth: 1280, scrollY: 0 });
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
	const globals = {
		window: dom,
		document: page,
		Node: PageNode,
		Element: dom.Element,
		HTMLElement: dom.HTMLElement,
		HTMLMediaElement: class {},
		HTMLTextAreaElement: class {},
		HTMLSelectElement: class {},
		HTMLInputElement: class {},
		Text: dom.Text,
		Comment: dom.Comment,
		MutationObserver: Observer,
		ResizeObserver: Observer,
		getComputedStyle: () => ({ getPropertyValue: () => '' }),
		customElements: { get: () => undefined },
		requestAnimationFrame: () => 1,
		cancelAnimationFrame: () => {}
	};
	for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
	/* Svelte looks for the page as it loads. */
	({ default: Overlay } = await import('./Overlay.svelte'));
});
afterAll(() => vi.unstubAllGlobals());
afterEach(async () => {
	if (shown) await unmount(shown);
	shown = undefined;
});

/** A sheet around one line of text, and the end of its way out, which the test gives. */
function sheet(onlyWhileShown: boolean) {
	let open = $state(false);
	let left: () => void = () => {};
	const line = createRawSnippet(() => ({ render: () => '<p>Lezioni</p>' }));
	shown = mount(Overlay, {
		target: page.body,
		props: {
			get open() {
				return open;
			},
			set open(now) {
				open = now;
			},
			title: 'Calendari',
			subheader: line,
			children: line,
			onlyWhileShown
		}
	});
	flushSync();
	Object.assign(page.querySelector('dialog')!, {
		getAnimations: () => [{ finished: new Promise<void>((resolve) => (left = resolve)) }]
	});
	return {
		lines: () => page.querySelectorAll('p').length,
		turn: async (now: boolean) => {
			open = now;
			flushSync();
			await tick();
			await tick();
		},
		leave: async () => {
			left();
			await new Promise((resolve) => setTimeout(resolve));
			flushSync();
		}
	};
}

it('builds what it holds as it opens, and keeps it until it has left the screen', async () => {
	const { lines, turn, leave } = sheet(true);
	expect(lines()).toBe(0);
	await turn(true);
	expect(lines()).toBe(2);
	await turn(false);
	expect(lines()).toBe(2);
	await leave();
	expect(lines()).toBe(0);
});

it('keeps what it holds when it opens again on its way out', async () => {
	const { lines, turn, leave } = sheet(true);
	await turn(true);
	await turn(false);
	await turn(true);
	await leave();
	expect(lines()).toBe(2);
	/* And on its next way out, though the first has ended meanwhile. */
	await turn(false);
	expect(lines()).toBe(2);
	await leave();
	expect(lines()).toBe(0);
});

it('otherwise holds it all the time', () => {
	expect(sheet(false).lines()).toBe(2);
});

it('takes the focus anew as its page changes, though the press left it there', async () => {
	let turned = $state('list');
	const line = createRawSnippet(() => ({ render: () => '<p>Lezioni</p>' }));
	shown = mount(Overlay, {
		target: page.body,
		props: {
			open: true,
			title: 'Calendari',
			children: line,
			get page() {
				return turned;
			}
		}
	});
	flushSync();
	const dialog = page.querySelector('dialog')!;
	const moves: string[] = [];
	let focused: Element | null = dialog;
	Object.defineProperty(page, 'activeElement', { configurable: true, get: () => focused });
	Object.assign(dialog, {
		blur: () => {
			moves.push('blur');
			focused = page.body;
		},
		focus: () => {
			moves.push('focus');
			focused = dialog;
		}
	});
	Object.assign(page.querySelector('dialog > .body')!, { scrollTo: () => {} });
	turned = 'import';
	flushSync();
	await tick();
	await tick();
	expect(moves).toEqual(['blur', 'focus']);
});

it('takes no finger’s drag over a body with nothing to scroll, which Firefox would reload the app by', () => {
	sheet(false);
	const body = page.querySelector('dialog .body')!;
	expect(body.classList.contains('still')).toBe(true);
	told.get(body)!(true);
	flushSync();
	expect(body.classList.contains('still')).toBe(false);
	told.get(body)!(false);
	flushSync();
	expect(body.classList.contains('still')).toBe(true);
});
