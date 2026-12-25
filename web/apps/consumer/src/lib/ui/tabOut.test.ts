import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tabOut } from './tabOut.ts';

let page: Document;
let focused: Element;
const get = (id: string) => page.getElementById(id) as unknown as HTMLElement;

beforeEach(() => {
	const window = parseHTML(`<html><body>
		<a id="before" href="/">before</a>
		<button id="anchor">menu</button>
		<div id="surface"><a id="first" href="/a">first</a><button id="last">last</button></div>
		<button id="off" disabled>off</button>
		<input type="radio" name="kind" id="unchecked"><input type="radio" name="kind" id="checked" checked>
		<button id="next">next</button>
		<div id="menu"><button tabindex="-1">up</button><button id="item" tabindex="-1">item</button><button tabindex="-1">down</button></div>
		<div id="choice"><input type="radio" name="size" id="one"><input type="radio" name="size" id="two"></div></body></html>`);
	page = window.document as unknown as Document;
	vi.stubGlobal('document', page);
	vi.stubGlobal('Element', window.Element);
	/* linkedom's Node lacks the constant. */
	vi.stubGlobal('Node', { DOCUMENT_POSITION_FOLLOWING: 4 });
	vi.stubGlobal('getComputedStyle', () => ({ visibility: 'visible' }));
	const proto = window.HTMLElement.prototype as unknown as Record<string, unknown>;
	Object.defineProperty(proto, 'getClientRects', { configurable: true, value: () => [{}] });
	Object.defineProperty(window.HTMLInputElement.prototype, 'checked', {
		configurable: true,
		get(this: Element) {
			return this.hasAttribute('checked');
		}
	});
	Object.defineProperty(page, 'activeElement', { configurable: true, get: () => focused });
});
afterEach(() => void vi.unstubAllGlobals());

/** Where a Tab pressed on `from` goes as it leaves `surface`; null when it does not. */
function tab(
	from: string,
	keys: Partial<KeyboardEvent> = {},
	{ surface = 'surface', apple = true } = {}
) {
	focused = get(from);
	const event = { key: 'Tab', shiftKey: false, altKey: false, ...keys } as KeyboardEvent;
	const out = tabOut(event, get(surface), get('anchor'), apple);
	return out && (out.to?.id ?? 'nowhere');
}

describe('Tab out of a menu or a popover', () => {
	it.each([
		['Tab', {}],
		['Option+Tab, which is how Safari reaches buttons and links', { altKey: true }]
	])('leaves past its ends only, on %s', (_, keys) => {
		expect(tab('first', keys)).toBeNull();
		/* Past the button that is off, and the radio its group skips. */
		expect(tab('last', keys)).toBe('checked');
		expect(tab('last', { ...keys, shiftKey: true })).toBeNull();
		expect(tab('first', { ...keys, shiftKey: true })).toBe('anchor');
	});

	it('leaves a menu at once, both ways, from any item', () => {
		const menu = { surface: 'menu' };
		/* What follows the anchor, wherever the menu itself stands in the page. */
		expect(tab('item', { altKey: true }, menu)).toBe('first');
		expect(tab('item', { altKey: true, shiftKey: true }, menu)).toBe('anchor');
	});

	it('leaves from a radio button past the others of its group, which Tab skips', () => {
		expect(tab('one', { altKey: true }, { surface: 'choice' })).toBe('first');
		expect(tab('two', { altKey: true, shiftKey: true }, { surface: 'choice' })).toBe('anchor');
	});

	it('leaves Alt+Tab to the system elsewhere, and other keys to whoever has them', () => {
		expect(tab('last', { altKey: true }, { apple: false })).toBeNull();
		expect(tab('last', {}, { apple: false })).toBe('checked');
		expect(tab('last', { ctrlKey: true })).toBeNull();
		expect(tab('last', { metaKey: true })).toBeNull();
		expect(tab('last', { key: 'Enter' })).toBeNull();
	});
});
