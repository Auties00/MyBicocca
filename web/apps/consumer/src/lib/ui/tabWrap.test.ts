import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { atEdge, GUARD, hasParts, keepTabInside, mayStop } from './tabWrap.ts';

let page: Document;
let focused: Element | null;
/* What the page lays out: linkedom draws nothing, so these stand in for the browser's layout. */
let hidden: Set<string>;
let scrolling: Set<string>;
const get = (id: string) => page.getElementById(id) as unknown as HTMLElement;

function load(html: string) {
	const window = parseHTML(`<main><button id="behind">behind</button></main>${html}`);
	page = window.document as unknown as Document;
	hidden = new Set();
	scrolling = new Set();
	vi.stubGlobal('document', page);
	vi.stubGlobal('Element', window.Element);
	vi.stubGlobal('HTMLElement', window.HTMLElement);
	vi.stubGlobal('getComputedStyle', (element: Element) => ({
		visibility: 'visible',
		overflowX: 'visible',
		overflowY: scrolling.has(element.id) ? 'auto' : 'visible'
	}));
	const proto = window.HTMLElement.prototype as unknown as Record<string, unknown>;
	Object.defineProperty(proto, 'getClientRects', {
		configurable: true,
		value(this: Element) {
			return hidden.has(this.id) ? [] : [{}];
		}
	});
	for (const [name, value] of [
		['scrollHeight', 100],
		['clientHeight', 50]
	] as const)
		Object.defineProperty(proto, name, {
			configurable: true,
			get(this: Element) {
				return scrolling.has(this.id) ? value : 0;
			}
		});
	Object.defineProperty(proto, 'focus', {
		configurable: true,
		value(this: Element) {
			moveFocus(this, window.Event as unknown as typeof Event);
		}
	});
	/* linkedom has no `checked`: the attribute stands in for it. */
	Object.defineProperty(window.HTMLInputElement.prototype, 'checked', {
		configurable: true,
		get(this: Element) {
			return this.hasAttribute('checked');
		}
	});
	focused = page.body;
	Object.defineProperty(page, 'activeElement', { configurable: true, get: () => focused });
}

/** What a browser does as an element takes the focus: `focus` on it if it had not, `focusin` up from it. */
function moveFocus(element: Element, Event: typeof globalThis.Event) {
	const before = focused;
	focused = element;
	if (before !== element) element.dispatchEvent(new Event('focus'));
	element.dispatchEvent(new Event('focusin', { bubbles: true }));
}

/** A Tab pressed where the focus is; returns where the page put the focus as the key went down. */
function tab(shift = false, modifiers: Partial<KeyboardEvent> = {}): Element | null {
	const { Event } = page.defaultView as unknown as { Event: typeof globalThis.Event };
	const event = Object.assign(new Event('keydown', { bubbles: true, cancelable: true }), {
		key: 'Tab',
		shiftKey: shift,
		...modifiers
	});
	(focused ?? page.body).dispatchEvent(event);
	return focused;
}

const guards = () => [...page.querySelectorAll(`[${GUARD}]`)];

afterEach(() => vi.unstubAllGlobals());

describe('mayStop and atEdge', () => {
	beforeEach(() =>
		load(`<dialog id="d">
			<button id="first">first</button>
			<button id="off" disabled>off</button>
			<div id="pane"><p id="text">text</p></div>
			<input type="radio" name="r" id="r1"><input type="radio" name="r" id="r2" checked>
			<button id="gone">gone</button>
			<div inert><button id="asleep">asleep</button></div>
			<button id="out" tabindex="-1">out</button>
			<button id="last">last</button>
		</dialog>`)
	);

	it('says no for what no browser stops on, yes for the rest', () => {
		hidden.add('gone');
		for (const id of ['off', 'gone', 'asleep', 'out', 'text', 'pane'])
			expect(mayStop(get(id))).toBe(false);
		for (const id of ['first', 'r2', 'last']) expect(mayStop(get(id))).toBe(true);
		/* A group with a checked button is entered there; its other buttons are skipped. */
		expect(mayStop(get('r1'))).toBe(false);
		/* An area that scrolls is a stop of its own in Firefox. */
		scrolling.add('pane');
		expect(mayStop(get('pane'))).toBe(true);
	});

	it('finds the edges: nothing a browser could stop on beyond the focus', () => {
		const d = get('d');
		expect(atEdge(d, get('last'), true)).toBe(true);
		expect(atEdge(d, get('first'), false)).toBe(true);
		expect(atEdge(d, get('first'), true)).toBe(false);
		expect(atEdge(d, get('last'), false)).toBe(false);
		/* Disabled, inert, not drawn or out of the order: still the edge. */
		hidden.add('gone');
		hidden.add('last');
		expect(atEdge(d, get('r2'), true)).toBe(true);
	});

	it('is never sure when a scrolling area or a positive tabindex could change the order', () => {
		const d = get('d');
		scrolling.add('pane');
		expect(atEdge(d, get('first'), false)).toBe(true);
		hidden.add('last');
		hidden.add('r2');
		expect(atEdge(d, get('first'), true)).toBe(false);
		get('first').setAttribute('tabindex', '2');
		expect(atEdge(d, get('first'), false)).toBe(false);
	});

	it('skips the rest of a radio group, which Tab leaves in one step', () => {
		load(`<dialog id="d"><button id="a">a</button>
			<input type="radio" name="q" id="q1"><input type="radio" name="q" id="q2"></dialog>`);
		expect(atEdge(get('d'), get('q1'), true)).toBe(true);
		expect(atEdge(get('d'), get('a'), true)).toBe(false);
	});

	it('knows the controls Tab moves within before leaving them', () => {
		load(`<input type="date" id="date"><input id="text"><iframe id="frame"></iframe>
			<video id="video" controls></video><button id="b">b</button>`);
		for (const id of ['date', 'frame', 'video']) expect(hasParts(get(id))).toBe(true);
		for (const id of ['text', 'b']) expect(hasParts(get(id))).toBe(false);
	});
});

describe('keepTabInside', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		load(`<dialog id="d" tabindex="-1">
			<h2>title</h2>
			<button id="first">first</button>
			<input type="date" id="date">
			<div popover id="menu"><button id="item">item</button></div>
			<iframe id="frame"></iframe>
			<button id="last">last</button>
		</dialog>`);
	});
	afterEach(() => vi.useRealTimers());

	it('adds its guards only while a Tab press needs them, at each end, and never leaves one focused', () => {
		const release = keepTabInside(get('d'));
		expect(guards()).toHaveLength(0);
		get('first').focus();
		tab();
		const [start, end] = guards();
		expect(get('d').firstChild).toBe(start);
		expect(get('d').lastChild).toBe(end);
		/* Still there a few tasks on, for Firefox for Android, whose move comes after the key. */
		vi.advanceTimersByTime(100);
		expect(guards()).toHaveLength(2);
		/* The press over, they are gone: a screen reader reading the dialog never meets them. */
		vi.advanceTimersByTime(400);
		expect(guards()).toHaveLength(0);
		get('last').focus();
		tab();
		release();
		expect(guards()).toHaveLength(0);
	});

	it('within the 400 ms: a second Tab keeps them and starts the time again', () => {
		keepTabInside(get('d'));
		get('first').focus();
		tab();
		vi.advanceTimersByTime(300);
		tab();
		vi.advanceTimersByTime(300);
		expect(guards()).toHaveLength(2);
		vi.advanceTimersByTime(100);
		expect(guards()).toHaveLength(0);
	});

	it('within the 400 ms: closing takes them away at once, and nothing runs after', () => {
		const release = keepTabInside(get('d'));
		get('last').focus();
		tab();
		release();
		expect(guards()).toHaveLength(0);
		get('behind').focus();
		vi.runAllTimers();
		expect(focused).toBe(get('behind'));
		/* A move through the dialog after it closed is no longer sent round. */
		get('d').focus();
		expect(focused).toBe(get('d'));
	});

	it('within the 400 ms: another dialog opened over it keeps its focus, and the guards go', () => {
		load(`<dialog id="d" tabindex="-1"><button id="first">first</button>
			<dialog id="inner" tabindex="-1"><button id="ok">ok</button></dialog>
			<button id="last">last</button></dialog>`);
		keepTabInside(get('d'));
		get('last').focus();
		tab();
		expect([...get('d').children].filter((child) => child.hasAttribute(GUARD))).toHaveLength(2);
		const releaseInner = keepTabInside(get('inner'));
		get('ok').focus();
		vi.advanceTimersByTime(400);
		expect(focused).toBe(get('ok'));
		expect([...get('d').children].filter((child) => child.hasAttribute(GUARD))).toHaveLength(0);
		releaseInner();
	});

	it('keeps them while a frame inside it has the focus, whose keys the page never hears', () => {
		keepTabInside(get('d'));
		get('frame').focus();
		vi.runAllTimers();
		expect(guards()).toHaveLength(2);
		get('last').focus();
		vi.runAllTimers();
		expect(guards()).toHaveLength(0);
	});

	it('from the last stop, moves the focus before the content for the browser to go on to the first', () => {
		keepTabInside(get('d'));
		get('last').focus();
		expect(tab()).toBe(guards()[0]);
		/* Not caught as a move out: the browser's own move goes on from there. */
		expect(focused).toBe(guards()[0]);
	});

	it('from the first stop, Shift+Tab moves it after the content for the browser to go to the last', () => {
		keepTabInside(get('d'));
		get('first').focus();
		expect(tab(true)).toBe(guards()[1]);
	});

	it('takes Option+Tab for Tab on Apple platforms only, and never Ctrl+Tab or Cmd+Tab', () => {
		keepTabInside(get('d'), true);
		get('last').focus();
		expect(tab(false, { altKey: true })).toBe(guards()[0]);
		get('first').focus();
		expect(tab(true, { altKey: true })).toBe(guards()[1]);
		get('last').focus();
		expect(tab(false, { ctrlKey: true })).toBe(get('last'));
		expect(tab(false, { metaKey: true })).toBe(get('last'));
		load(`<dialog id="d" tabindex="-1"><button id="only">only</button></dialog>`);
		keepTabInside(get('d'), false);
		get('only').focus();
		expect(tab(false, { altKey: true })).toBe(get('only'));
	});

	it('leaves the browser alone inside: between stops, and on a field with parts of its own', () => {
		keepTabInside(get('d'));
		get('first').focus();
		expect(tab()).toBe(get('first'));
		get('date').focus();
		expect(tab()).toBe(get('date'));
		expect(tab(true)).toBe(get('date'));
	});

	it('on the dialog itself, leaves Tab to the browser (its first stop) and turns Shift+Tab round', () => {
		keepTabInside(get('d'));
		get('d').focus();
		expect(tab()).toBe(get('d'));
		/* Not a stop while the dialog has the focus, so the browser's Tab goes past it. */
		expect(guards()[0].getAttribute('tabindex')).toBe('-1');
		expect(tab(true)).toBe(guards()[1]);
	});

	it('leaves a key pressed in a menu inside it to the menu', () => {
		keepTabInside(get('d'));
		get('item').focus();
		expect(tab()).toBe(get('item'));
		expect(guards()).toHaveLength(0);
	});

	it('goes round through a toast standing at the end of it', () => {
		load(`<dialog id="d" tabindex="-1">
			<button id="first">first</button>
			<button id="last">last</button>
			<section popover="manual" class="toaster"><button id="x">x</button></section>
		</dialog>`);
		keepTabInside(get('d'));
		get('last').focus();
		expect(tab()).toBe(get('last'));
		get('x').focus();
		expect(tab()).toBe(guards()[0]);
		get('first').focus();
		expect(tab(true)).toBe(guards()[1]);
	});

	it('sends a move the browser made out of the content round to the other end', () => {
		keepTabInside(get('d'));
		get('date').focus();
		tab();
		const [start, end] = guards() as HTMLElement[];
		end.focus();
		expect(focused).toBe(get('first'));
		start.focus();
		expect(focused).toBe(get('last'));
	});

	it('sends round a Tab move that passes through the dialog itself (Firefox for Android)', () => {
		keepTabInside(get('d'));
		get('first').focus();
		tab(true);
		/* The browser, going on from the guard, lands on the dialog on its way out. */
		get('d').focus();
		expect(focused).toBe(get('last'));
		get('last').focus();
		tab();
		get('d').focus();
		expect(focused).toBe(get('first'));
		/* Not once the press is over: the dialog focused by a script stays focused. */
		vi.runAllTimers();
		get('d').focus();
		expect(focused).toBe(get('d'));
	});

	it('ends the press with a click or another key: the dialog focused then keeps the focus', () => {
		const { Event } = page.defaultView as unknown as { Event: typeof globalThis.Event };
		keepTabInside(get('d'));
		get('first').focus();
		tab();
		/* A click on the dialog's text, which focuses the dialog. */
		page.dispatchEvent(new Event('pointerdown'));
		get('d').focus();
		expect(focused).toBe(get('d'));
		get('first').focus();
		tab();
		/* Enter on a control whose action focuses the dialog. */
		page.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Enter' }));
		get('d').focus();
		expect(focused).toBe(get('d'));
		/* Shift held for Shift+Tab is part of the press. */
		get('first').focus();
		tab(true);
		page.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Shift' }));
		get('d').focus();
		expect(focused).toBe(get('last'));
	});

	it('with nothing to stop on, keeps the focus on the dialog', () => {
		load(`<dialog id="d" tabindex="-1"><p>only text</p></dialog>`);
		keepTabInside(get('d'));
		get('d').focus();
		tab();
		(guards()[1] as HTMLElement).focus();
		expect(focused).toBe(get('d'));
		vi.runAllTimers();
		expect(guards()).toHaveLength(0);
		expect(focused).toBe(get('d'));
	});
});
