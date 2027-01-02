import { parseHTML } from 'linkedom';
import { createRawSnippet, flushSync, mount, unmount } from 'svelte';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { PopoverPlacement, PopoverTriggerProps } from './Popover.svelte';

let page: Document;
let shown: object;
let anchors = true;
let vendor = 'Google Inc.';
let Popover: (typeof import('./Popover.svelte'))['default'];
/** How the menu is drawn: at 97% and 4 px lower while it opens, above its button. */
let drawn = { transform: 'none', left: 12, top: 408.5 };
/** Its button: at the foot of the app's bar, in a window of 1280 x 800. */
const AT_THE_FOOT = { left: 12, top: 634, right: 244, bottom: 688, width: 232 };
let button: typeof AT_THE_FOOT;
/** All of a page zoomed with two fingers, as the part on screen sees it. */
let corner = { left: 0, top: 0, right: 0, bottom: 0 };
const frames = new Map<number, () => void>();
let lastFrame = 0;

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
		navigator: {
			get vendor() {
				return vendor;
			}
		},
		customElements: { get: () => undefined },
		requestAnimationFrame: (run: () => void) => (frames.set(++lastFrame, run), lastFrame),
		cancelAnimationFrame: (id: number) => frames.delete(id),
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
	const { matches } = dom.HTMLElement.prototype;
	Object.assign(dom.HTMLElement.prototype, {
		showPopover(this: HTMLElement) {
			this.classList.add(':popover-open');
		},
		hidePopover(this: HTMLElement) {
			this.classList.remove(':popover-open');
		},
		matches(this: HTMLElement, selector: string) {
			if (/^:(popover-)?open$/.test(selector)) throw new SyntaxError(selector);
			return matches.call(this, selector);
		},
		getBoundingClientRect(this: HTMLElement) {
			if (/inset:\s*0/.test(this.style.cssText)) return corner;
			if (this.localName === 'button')
				return this.isConnected ? button : { left: 0, top: 0, right: 0, bottom: 0, width: 0 };
			return { left: drawn.left, top: drawn.top, right: 244, bottom: 739 };
		}
	});
	Object.defineProperties(dom.HTMLElement.prototype, {
		offsetWidth: { configurable: true, value: 233 },
		offsetHeight: { configurable: true, value: 330 }
	});
	/* Svelte looks for the page as it loads. */
	({ default: Popover } = await import('./Popover.svelte'));
});
afterAll(() => vi.unstubAllGlobals());

/** Beside which edge of its button the menu is asked to stand. */
let placement = $state<PopoverPlacement>('bottom-start');

function build(open = false) {
	shown = mount(Popover, {
		target: page.body,
		props: {
			open,
			get placement() {
				return placement;
			},
			trigger: createRawSnippet((props: () => PopoverTriggerProps) => ({
				render: () =>
					`<button style="${props().style}" aria-controls="${props()['aria-controls']}">Marco Rossi</button>`,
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
	button = AT_THE_FOOT;
	placement = 'bottom-start';
	frames.clear();
	anchors = true;
	vendor = 'Google Inc.';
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

it('opens at the first press of a page just loaded', () => {
	const now = vi.spyOn(performance, 'now').mockReturnValue(100);
	press();
	now.mockRestore();
	expect(menu().classList.contains(':popover-open')).toBe(true);
});

it('is left alone where the app places it itself', async () => {
	await unmount(shown);
	anchors = false;
	build();
	press();
	toggles('closed');
	expect(style('inset')).toBe('');
});

it('in Safari neither a menu nor its button carries an anchor, closed or open', async () => {
	const button = () => page.querySelector('button')!.getAttribute('style') ?? '';
	const carried = () => [button(), style('position-anchor'), menu().classList.contains('manual')];
	expect(carried()).toEqual([
		expect.stringContaining('anchor-name: --popover-'),
		expect.stringContaining('--popover-'),
		false
	]);
	await unmount(shown);
	vendor = 'Apple Computer, Inc.';
	build();
	expect(carried()).toEqual(['', '', true]);
	press();
	toggles('open');
	expect(carried()).toEqual(['', '', true]);
	toggles('closed');
	expect(carried()).toEqual(['', '', true]);
});

/** Safari from 26 on: the menu, open or closed, is placed by the app. */
async function inSafari(open = false) {
	await unmount(shown);
	vendor = 'Apple Computer, Inc.';
	build(open);
}
const stands = () => [menu().dataset.side, style('--x'), style('--y')];
/** Its menu is told to be open, as the browser does right after. */
function opened() {
	menu().dispatchEvent(Object.assign(new page.defaultView!.Event('toggle'), { newState: 'open' }));
	flushSync();
}
function nextFrame() {
	const due = [...frames.values()];
	frames.clear();
	due.forEach((run) => run());
	flushSync();
}

it('in Safari it opens on the side with room, and stays beside its button as that moves', async () => {
	await inSafari();
	press();
	expect(stands()).toEqual(['top-start', '12px', '628px']);
	// Between the button and the window's upper edge, 6 px and 8 px from them.
	expect(style('--room-high')).toBe('636px');
	opened();
	nextFrame();
	expect(stands()).toEqual(['top-start', '12px', '628px']);
	// The page is laid out again: no scroll and no resize tells of it.
	button = { left: 300, top: 40, right: 532, bottom: 94, width: 232 };
	nextFrame();
	expect(stands()).toEqual(['bottom-start', '300px', '100px']);
	menu().dispatchEvent(
		Object.assign(new page.defaultView!.Event('toggle'), { newState: 'closed' })
	);
	flushSync();
	nextFrame();
	button = AT_THE_FOOT;
	nextFrame();
	expect(stands()).toEqual(['bottom-start', '300px', '100px']);
});

it('in Safari a menu that is open as it is mounted stands beside its button too', async () => {
	await inSafari(true);
	expect(stands()).toEqual(['top-start', '12px', '628px']);
});

it('in Safari a menu that is placed again keeps what it had scrolled to', async () => {
	await inSafari();
	press();
	opened();
	nextFrame();
	/* Without its limit it needs no scrolling, and the browser takes it back to its start. */
	let scrolled = 120;
	Object.defineProperties(menu(), {
		offsetHeight: { get: () => (style('--room-high') ? 330 : ((scrolled = 0), 900)) },
		scrollTop: { get: () => scrolled, set: (to: number) => (scrolled = to) }
	});
	button = { ...AT_THE_FOOT, top: 600, bottom: 654 };
	nextFrame();
	expect(style('--y')).toBe('594px');
	expect(scrolled).toBe(120);
});

it('where nothing is anchored a menu that is open as it is mounted stands by its button', async () => {
	await unmount(shown);
	anchors = false;
	button = { left: 300, top: 40, right: 532, bottom: 94, width: 232 };
	build(true);
	expect(stands()).toEqual(['bottom-start', '300px', '100px']);
});

it('in Safari an open menu goes to the button that takes the place of its own, on its side', async () => {
	await inSafari();
	button = { left: 12, top: 100, right: 244, bottom: 154, width: 232 };
	placement = 'top-start';
	press();
	opened();
	nextFrame();
	// No room above it: turned to stand below.
	expect(stands()).toEqual(['bottom-start', '12px', '160px']);
	expect(style('--room-high')).not.toBe('');
	// The app's bar becomes the narrow one as an iPad is turned upright.
	const own = page.querySelector('button')!;
	const next = page.createElement('button');
	next.setAttribute('aria-controls', own.getAttribute('aria-controls')!);
	own.replaceWith(next);
	button = { left: 16, top: 700, right: 64, bottom: 748, width: 48 };
	placement = 'right-end';
	flushSync();
	nextFrame();
	expect(stands()).toEqual(['right-end', '70px', '748px']);
	expect(style('--room-high')).toBe('');
	// And back.
	next.replaceWith(own);
	button = { left: 12, top: 634, right: 244, bottom: 688, width: 232 };
	placement = 'top-start';
	flushSync();
	nextFrame();
	expect(stands()).toEqual(['top-start', '12px', '628px']);
});

it('in Safari a menu opened again stands where its button is now', async () => {
	await inSafari();
	press();
	opened();
	nextFrame();
	expect(stands()).toEqual(['top-start', '12px', '628px']);
	toggles('closed');
	menu().hidePopover();
	menu().dispatchEvent(
		Object.assign(new page.defaultView!.Event('toggle'), { newState: 'closed' })
	);
	flushSync();
	button = { left: 300, top: 40, right: 532, bottom: 94, width: 232 };
	const now = vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 1000);
	press();
	expect(stands()).toEqual(['bottom-start', '300px', '100px']);
	now.mockRestore();
});

it('in Safari a menu on a page zoomed with two fingers stands by its button', async () => {
	await inSafari();
	/* Measured on an iPad, zoomed 3.68 times: the menu had stood 588 px to the left, out of sight. */
	button = { left: 183, top: 90, right: 227, bottom: 134, width: 44 };
	corner = { left: -589, top: 0, right: 251, bottom: 698 };
	placement = 'bottom-end';
	const visualViewport = { scale: 3.68, width: 227, height: 198 };
	Object.defineProperty(page.documentElement, 'clientWidth', { configurable: true, value: 840 });
	Object.assign(window, { innerWidth: 227, innerHeight: 198, visualViewport });
	press();
	// Its right edge at the button's: 227 px on screen, 589 + 227 from the page's corner.
	expect(stands()).toEqual(['bottom-end', '816px', '140px']);
	// The page is moved under the two fingers: the menu stays where it is on it.
	opened();
	button = { left: 283, top: 140, right: 327, bottom: 184, width: 44 };
	corner = { left: -489, top: 50, right: 351, bottom: 748 };
	nextFrame();
	Object.assign(window, { innerWidth: 1280, innerHeight: 800, visualViewport: undefined });
	expect(stands()).toEqual(['bottom-end', '816px', '140px']);
});
