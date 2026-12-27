import { parseHTML } from 'linkedom';
import { createRawSnippet, flushSync, mount, unmount } from 'svelte';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';

let page: Document;
let shown: object;
let anchors = true;
let Popover: (typeof import('./Popover.svelte'))['default'];
/** How the menu is drawn: at 97% and 4 px lower while it opens, above its button. */
let drawn = { transform: 'none', left: 12, top: 408.5 };

/** A page Svelte can build the menu in: linkedom, and what of a browser it has not. */
beforeAll(async () => {
	const dom = parseHTML('<!doctype html><html><head></head><body></body></html>');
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
	const scale = () => (drawn.transform === 'none' ? 1 : 0.97);
	Object.assign(dom, { innerWidth: 1280, innerHeight: 800 });
	const globals = {
		window: dom,
		document: page,
		Node: PageNode,
		Element: dom.Element,
		HTMLElement: dom.HTMLElement,
		HTMLMediaElement: class {},
		Text: dom.Text,
		Comment: dom.Comment,
		CSS: { supports: () => anchors, escape: (text: string) => text },
		customElements: { get: () => undefined },
		requestAnimationFrame: () => 1,
		cancelAnimationFrame: () => {},
		getComputedStyle: () => ({
			getPropertyValue: () => '',
			transform: drawn.transform,
			transformOrigin: '0px 330px',
			width: '232.5px',
			height: '330.25px'
		}),
		DOMMatrixReadOnly: class {
			a = scale();
			d = scale();
			e = 0;
			f = drawn.transform === 'none' ? 0 : 4;
		}
	};
	for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
	Object.assign(dom.HTMLElement.prototype, {
		showPopover() {},
		hidePopover() {},
		getBoundingClientRect: () => ({ left: drawn.left, top: drawn.top, right: 244, bottom: 739 })
	});
	Object.defineProperties(dom.HTMLElement.prototype, {
		offsetWidth: { configurable: true, value: 233 },
		offsetHeight: { configurable: true, value: 330 }
	});
	/* Svelte looks for the page as it loads. */
	({ default: Popover } = await import('./Popover.svelte'));
});
afterAll(() => vi.unstubAllGlobals());

function build() {
	shown = mount(Popover, {
		target: page.body,
		props: {
			trigger: createRawSnippet((props: () => { onclick: (event: MouseEvent) => void }) => ({
				render: () => '<button>Marco Rossi</button>',
				setup: (button) => button.addEventListener('click', props().onclick as EventListener)
			})),
			children: createRawSnippet(() => ({ render: () => '<a href="/settings">Impostazioni</a>' })),
			width: '232px'
		}
	});
	flushSync();
}

beforeEach(() => {
	drawn = { transform: 'none', left: 12, top: 408.5 };
	anchors = true;
	build();
});
afterEach(() => unmount(shown));

const menu = () => page.querySelector<HTMLElement>('[popover]')!;
const style = (name: string) => menu().style.getPropertyValue(name) ?? '';
const toggles = (newState: 'open' | 'closed') =>
	menu().dispatchEvent(Object.assign(new page.defaultView!.Event('beforetoggle'), { newState }));
const press = () => {
	page.querySelector('button')!.click();
	flushSync();
};

it('fades where it stood, without the fallbacks that hang Safari', () => {
	press();
	toggles('open');
	expect(style('position-try-fallbacks')).toBe('');
	toggles('closed');
	expect(style('position-try-fallbacks')).toBe('none');
	expect(style('position-area')).toBe('none');
	expect(style('inset')).toBe('408.5px auto auto 12px');
	expect(style('width')).toBe('232.5px');
	expect(style('height')).toBe('330.25px');
});

it('closed while it still opens, it stays where it would have stood', () => {
	press();
	drawn = { transform: 'matrix(0.97, 0, 0, 0.97, 0, 4)', left: 12, top: 422.4 };
	toggles('closed');
	expect(parseFloat(style('inset'))).toBeCloseTo(408.5);
});

it('opens beside its button again', () => {
	press();
	toggles('closed');
	press();
	for (const name of ['position-try-fallbacks', 'position-area', 'inset', 'margin', 'height'])
		expect(style(name)).toBe('');
	expect(style('inline-size')).toBe('232px');
});

it('is left alone where the app places it itself', async () => {
	await unmount(shown);
	anchors = false;
	build();
	press();
	toggles('closed');
	expect(style('inset')).toBe('');
});
