import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installPressWhileTyping } from './pressWhileTyping.ts';

let page: Document;
let focused: Element | null;
let remove: () => void;
const get = (id: string) => page.getElementById(id) as unknown as HTMLElement;

/** What a finger or a mouse sends. Returns whether the press was allowed to move the focus. */
function press(id: string, pointerType = 'touch', cancel = false): boolean {
	const { Event } = page.defaultView as unknown as { Event: typeof globalThis.Event };
	const send = (type: string, extra: object) => {
		const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), extra);
		get(id).dispatchEvent(event);
		return event;
	};
	send('pointerdown', { pointerType });
	if (cancel) get(id).addEventListener('mousedown', (event) => event.preventDefault());
	const down = send('mousedown', { button: 0 });
	send('click', { button: 0 });
	return !down.defaultPrevented;
}

beforeEach(() => {
	const window = parseHTML(
		'<input id="field"><button id="send"><span id="icon"></span></button><p id="text"></p>'
	);
	page = window.document as unknown as Document;
	vi.stubGlobal('Element', window.Element);
	vi.stubGlobal('HTMLElement', window.HTMLElement);
	vi.stubGlobal('Node', window.Node);
	for (const name of ['HTMLInputElement', 'HTMLTextAreaElement', 'HTMLSelectElement'] as const) {
		vi.stubGlobal(name, window[name]);
	}
	focused = get('field');
	Object.defineProperty(page, 'activeElement', { configurable: true, get: () => focused });
	for (const id of ['field', 'send'])
		get(id).focus = vi.fn(() => {
			focused = get(id);
		});
	remove = installPressWhileTyping(page);
});
afterEach(() => {
	remove();
	vi.unstubAllGlobals();
});

describe('installPressWhileTyping', () => {
	it('holds the focus in the field until the tap has landed, then gives it to the button', () => {
		// linkedom runs no capturing listener first, as browsers do: that the button has the focus before
		// its own click handlers is for the suite on a phone to see.
		let whilePressed: Element | null = null;
		get('send').addEventListener('mousedown', () => (whilePressed = focused));
		expect(press('icon')).toBe(false);
		expect(whilePressed).toBe(get('field'));
		expect(focused).toBe(get('send'));
		expect(get('send').focus).toHaveBeenCalledWith({ preventScroll: true });
	});

	it.each([
		['a pen', 'pen'],
		['a press that does not say what made it', '']
	])('does so for %s', (_, pointerType) => {
		expect(press('send', pointerType)).toBe(false);
		expect(focused).toBe(get('send'));
	});

	it('leaves alone a mouse, a press on plain text and a press when nobody types', () => {
		expect(press('send', 'mouse')).toBe(true);
		expect(press('text')).toBe(true);
		focused = page.body;
		expect(press('send')).toBe(true);
		expect(get('send').focus).not.toHaveBeenCalled();
	});

	it('leaves alone a control that keeps the focus in the field itself', () => {
		press('send', 'touch', true);
		expect(get('send').focus).not.toHaveBeenCalled();
	});
});
