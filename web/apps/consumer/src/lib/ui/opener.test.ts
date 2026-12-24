import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { focusBack, focusFell, installOpenerTracking, openerFor } from './opener.ts';

let page: Document;
let focused: Element | null;
let remove: () => void;
const get = (id: string) => page.getElementById(id) as unknown as HTMLElement;

function send(id: string, type: string) {
	const { Event } = page.defaultView as unknown as { Event: typeof globalThis.Event };
	get(id).dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
}

/** A click as Safari makes it: the focus stays where it was (on the page). */
function press(id: string) {
	send(id, 'pointerdown');
	send(id, 'click');
}

beforeEach(() => {
	vi.useFakeTimers();
	const window = parseHTML(
		`<html><body><main id="main" tabindex="-1"><button id="open"><span id="icon"></span></button>
		<input id="field"><p id="text">text</p></main>
		<dialog id="layer"><button id="inside">inside</button></dialog></body></html>`
	);
	page = window.document as unknown as Document;
	vi.stubGlobal('Element', window.Element);
	vi.stubGlobal('HTMLElement', window.HTMLElement);
	Object.defineProperty(window.HTMLElement.prototype, 'getClientRects', {
		configurable: true,
		value: () => [{}]
	});
	focused = page.body;
	Object.defineProperty(page, 'activeElement', { configurable: true, get: () => focused });
	remove = installOpenerTracking(page);
});
afterEach(() => {
	remove();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('openerFor', () => {
	it('takes the control pressed when the click left the focus on the page (Safari)', () => {
		press('icon');
		expect(openerFor(get('layer'), page)).toBe(get('open'));
	});

	it('takes it too over whatever had the focus before the press', () => {
		focused = get('field');
		press('open');
		expect(openerFor(get('layer'), page)).toBe(get('open'));
	});

	it('takes the focused control when no press opened the layer, or the press focused it', () => {
		focused = get('field');
		expect(openerFor(get('layer'), page)).toBe(get('field'));
		focused = get('open');
		press('icon');
		expect(openerFor(get('layer'), page)).toBe(get('open'));
	});

	it('forgets the press once its task is over: a layer opened later is not its', () => {
		press('open');
		vi.runAllTimers();
		expect(openerFor(get('layer'), page)).toBeNull();
	});

	it('never takes a press on no control, one inside the layer, or a control that has gone', () => {
		press('text');
		expect(openerFor(get('layer'), page)).toBeNull();
		press('inside');
		expect(openerFor(get('layer'), page)).toBeNull();
		press('open');
		get('open').remove();
		expect(openerFor(get('layer'), page)).toBeNull();
	});
});

describe('focusFell', () => {
	it('takes the focus on what holds the opener for fallen (WebKit focuses main on a press)', () => {
		focused = get('main');
		expect(focusFell(get('open'), page)).toBe(true);
		focused = page.body;
		expect(focusFell(get('open'), page)).toBe(true);
	});

	it('leaves alone a focus put elsewhere on purpose, or already on the opener', () => {
		focused = get('field');
		expect(focusFell(get('open'), page)).toBe(false);
		focused = get('open');
		expect(focusFell(get('open'), page)).toBe(false);
	});

	it('takes a focus left in a closed dialog for fallen', () => {
		focused = get('inside');
		expect(focusFell(get('open'), page)).toBe(true);
		get('layer').setAttribute('open', '');
		expect(focusFell(get('open'), page)).toBe(false);
	});
});

describe('openerFor, in WebKit', () => {
	it('takes the pressed control when the press focused its focusable ancestor', () => {
		focused = get('main');
		press('icon');
		expect(openerFor(get('layer'), page)).toBe(get('open'));
	});
});

describe('focusBack', () => {
	it('draws no keyboard ring after a pointer press, and leaves the browser to it after a key', () => {
		const focus = vi.fn();
		get('open').focus = focus;
		press('open');
		focusBack(get('open'));
		expect(focus).toHaveBeenLastCalledWith({ focusVisible: false });
		send('field', 'keydown');
		focusBack(get('open'));
		expect(focus).toHaveBeenLastCalledWith(undefined);
	});
});
