import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	focusBack,
	focusBackIfFallen,
	focusFell,
	installOpenerTracking,
	leaveFieldIn,
	openerFor
} from './opener.ts';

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
		<input id="field"><input id="file" type="file" tabindex="-1"><p id="text">text</p><div id="group" tabindex="-1"><button id="other">other</button></div></main>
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
		/* A part of the control pressed that can have the focus itself. */
		focused = get('icon');
		press('open');
		expect(openerFor(get('layer'), page)).toBe(get('icon'));
	});

	it('still has it for a layer that opens later, while the focus stays where the press left it', () => {
		focused = get('main');
		press('icon');
		vi.runAllTimers();
		expect(openerFor(get('layer'), page)).toBe(get('open'));
	});

	it('forgets it once the focus moves, after the press or in its own handlers', () => {
		press('open');
		vi.runAllTimers();
		focused = get('field');
		send('field', 'focusin');
		focused = page.body;
		expect(openerFor(get('layer'), page)).toBeNull();

		press('open');
		focused = get('field');
		send('field', 'focusin');
		vi.runAllTimers();
		expect(openerFor(get('layer'), page)).toBe(get('field'));
	});

	it('keeps it as a menu that closes in its handlers puts the focus back on what holds it', () => {
		press('open');
		focused = get('main');
		send('main', 'focusin');
		vi.runAllTimers();
		expect(openerFor(get('layer'), page)).toBe(get('open'));
	});

	it("forgets a press that left the focus in a field, as an editor's tools do", () => {
		focused = get('field');
		press('open');
		vi.runAllTimers();
		expect(openerFor(get('layer'), page)).toBe(get('field'));
	});

	it('forgets it when the focus only goes away, after the press', () => {
		press('open');
		vi.runAllTimers();
		send('main', 'focusout');
		expect(openerFor(get('layer'), page)).toBeNull();
	});

	it('goes by the last of two quick presses', () => {
		press('open');
		press('other');
		focused = get('group');
		vi.runAllTimers();
		expect(openerFor(get('layer'), page)).toBe(get('other'));
	});

	it('never takes a hidden file input its button clicks, nor a control of a closed dialog', () => {
		press('open');
		press('file');
		expect(openerFor(get('layer'), page)).toBeNull();
		press('inside');
		expect(openerFor(get('main'), page)).toBeNull();
		get('layer').setAttribute('open', '');
		expect(openerFor(get('text'), page)).toBe(get('inside'));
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
	it('scrolls nothing, and draws no keyboard ring after a pointer press only', () => {
		const focus = vi.fn();
		get('open').focus = focus;
		press('open');
		focusBack(get('open'));
		expect(focus).toHaveBeenLastCalledWith({ preventScroll: true, focusVisible: false });
		send('field', 'keydown');
		focusBack(get('open'));
		expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
	});
});

describe('leaveFieldIn', () => {
	const left = (id: string) => {
		const blur = vi.fn();
		get(id).blur = blur;
		focused = get(id);
		leaveFieldIn(get('layer'), page);
		return blur.mock.calls.length > 0;
	};

	it('takes the focus out of a field in the layer that closes, and out of nothing else', () => {
		get('layer').append(page.createElement('textarea'));
		get('layer').lastElementChild!.id = 'typed';
		expect(left('typed')).toBe(true);
		expect(left('inside'), 'a button brings up no keyboard').toBe(false);
		expect(left('field'), 'a field elsewhere, as in a sheet that took its place').toBe(false);
	});
});

describe('focusBackIfFallen', () => {
	it('gives the focus back to a control still shown, when nothing else took it', () => {
		const back = vi.fn();
		const open = get('open');
		open.focus = back;
		focused = get('main');
		focusBackIfFallen(open, page);
		expect(back).toHaveBeenCalledTimes(1);

		focused = get('field');
		focusBackIfFallen(open, page);
		focused = get('main');
		const boxes = vi.spyOn(open, 'getClientRects').mockReturnValue([] as unknown as DOMRectList);
		focusBackIfFallen(open, page);
		boxes.mockRestore();
		open.remove();
		focused = page.body;
		focusBackIfFallen(open, page);
		focusBackIfFallen(null, page);
		expect(back).toHaveBeenCalledTimes(1);
	});
});
