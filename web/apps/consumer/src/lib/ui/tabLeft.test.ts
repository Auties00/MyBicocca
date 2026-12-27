import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { onTabLeft } from './tabLeft.ts';

let page: Document;
let focused: Element;
let stop: () => void;
const left = vi.fn();
const get = (id: string) => page.getElementById(id) as unknown as HTMLElement;

beforeEach(() => {
	const window = parseHTML(`<html><body><button id="event">event</button>
		<div id="layer"><button id="close">close</button><a id="course" href="/a">course</a>
			<dialog open><button id="confirm">confirm</button></dialog></div>
		<button id="next">next</button></body></html>`);
	page = window.document as unknown as Document;
	vi.stubGlobal('document', page);
	vi.stubGlobal('Node', window.Node);
	vi.stubGlobal('Element', window.Element);
	Object.defineProperty(page, 'activeElement', { configurable: true, get: () => focused });
	left.mockClear();
	stop = onTabLeft(get('layer'), left, false);
	focused = get('close');
});
afterEach(() => {
	stop();
	vi.unstubAllGlobals();
});

const dispatch = (type: string, on: Element, values: object, cancelable = false) => {
	const event = new page.defaultView!.Event(type, { bubbles: true, cancelable });
	on.dispatchEvent(Object.assign(event, values));
	return event;
};
const key = (values: object) => dispatch('keydown', focused, { key: 'Tab', ...values }, true);
/** The browser moves the focus; without `to`, to its own bars. */
function moves(to: string | null) {
	const from = focused;
	focused = to ? get(to) : page.body;
	dispatch('focusout', from, { relatedTarget: to && focused });
}

it.each(['next', null])('is told when Tab passes over the link and leaves for %s', (to) => {
	key({});
	moves(to);
	expect(left).toHaveBeenCalledOnce();
});

it('is not told of a move inside, nor of a press `tabOut` has answered', () => {
	key({});
	moves('course');
	key({}).preventDefault();
	moves('next');
	expect(left).not.toHaveBeenCalled();
});

it('is not told when Tab leaves a dialog opened from inside it for the bars of the browser', () => {
	focused = get('confirm');
	key({});
	moves(null);
	expect(left).not.toHaveBeenCalled();
});

it('is not told when anything else takes the focus: a click, another key, another window', () => {
	key({});
	dispatch('keyup', focused, { key: 'Tab' });
	moves('next');
	focused = get('close');
	key({ altKey: true });
	moves('next');
	focused = get('close');
	key({});
	dispatch('focusout', focused, { relatedTarget: null });
	expect(left).not.toHaveBeenCalled();
});
