import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Listener = (event: unknown) => void;
let listeners: Map<string, Listener>;
let page: Document;
let tapOnlyCloses: (surface: HTMLElement) => () => void;
let tapsBeside: () => boolean;
const get = (id: string) => page.getElementById(id) as unknown as HTMLElement;

beforeEach(async () => {
	const { window, document } = parseHTML(`<html><body>
		<a id="row" href="/row"><b id="name">row</b></a>
		<button id="own" aria-haspopup="menu" aria-controls="menu">menu</button>
		<button id="other" aria-haspopup="menu" aria-controls="else">other</button>
		<button id="event" aria-haspopup="dialog">event</button>
		<section class="toaster"><button id="undo">undo</button></section>
		<div id="menu" class=":popover-open"><button id="item">item</button></div>
		<div id="inner" class=":popover-open"></div>
		<dialog id="signout" open><button id="confirm">Esci</button></dialog>
		<dialog id="sheet" open><div id="sheetmenu" class=":popover-open"><button id="sheetitem">x</button></div><button id="sheetrow">row</button></dialog>
		<dialog id="shut"><button id="shutbutton">x</button></dialog></body></html>`);
	page = document as unknown as Document;
	listeners = new Map();
	vi.stubGlobal('Element', window.Element);
	vi.stubGlobal('window', {
		addEventListener: (type: string, listener: Listener, capture: boolean) => {
			expect(capture).toBe(true);
			listeners.set(type, listener);
		}
	});
	vi.resetModules();
	({ tapOnlyCloses, tapsBeside } = await import('./tapBeside.ts'));
});
afterEach(() => vi.unstubAllGlobals());

const send = (type: string, event: object = {}) => listeners.get(type)?.(event);
const down = (id: string, event: object = {}) =>
	send('pointerdown', { target: get(id), isPrimary: true, button: 0, timeStamp: 1000, ...event });

/** Whether the page hears of the click, once the press is over. */
function heard(from: object = {}, up: object = {}) {
	send('pointerup', { isPrimary: true, timeStamp: 1080, ...up });
	const event = {
		isTrusted: true,
		timeStamp: 1080,
		preventDefault: vi.fn(),
		stopImmediatePropagation: vi.fn(),
		...from
	};
	send('click', event);
	expect(event.preventDefault.mock.calls.length).toBe(
		event.stopImmediatePropagation.mock.calls.length
	);
	return !event.preventDefault.mock.calls.length;
}

describe('a tap beside an open menu', () => {
	it('only closes it, wherever it lands, also when the menu has closed before the click', () => {
		for (const id of ['row', 'name', 'event']) {
			const closed = tapOnlyCloses(get('menu'));
			down(id);
			closed();
			expect(heard(), id).toBe(false);
			expect(heard(), 'the next click').toBe(true);
			down(id);
			expect(heard(), 'the next tap').toBe(true);
		}
	});

	it('leaves a press inside an open dialog to the dialog, the menu under it or not', () => {
		// The sign-out's "Esci", over the account menu that opened it (iPad 15.5: the first tap was eaten).
		tapOnlyCloses(get('menu'));
		down('confirm');
		expect(heard(), 'in a dialog the menu is not part of').toBe(true);
		// A menu inside the dialog keeps its rule there: a tap beside it in the same dialog only closes it.
		tapOnlyCloses(get('sheetmenu'));
		down('sheetrow');
		expect(heard(), 'beside a menu inside the dialog').toBe(false);
		// A closed dialog is no dialog: the tap is beside the menu, as anywhere on the page.
		tapOnlyCloses(get('menu'));
		down('shutbutton');
		expect(heard(), 'in a closed dialog').toBe(false);
	});

	it('lets through what is in the menu, its own button, the button of another and a toast', () => {
		tapOnlyCloses(get('menu'));
		for (const id of ['item', 'own', 'other', 'undo']) {
			down(id);
			expect(heard(), id).toBe(true);
		}
	});

	it('lets through a scroll, a long press, a second finger, another button and the keyboard', () => {
		tapOnlyCloses(get('menu'));
		for (const type of ['pointercancel', 'contextmenu', 'keydown']) {
			down('row');
			send(type);
			expect(heard(), type).toBe(true);
		}
		down('row');
		expect(heard({ timeStamp: 1501 }, { timeStamp: 1501 }), 'held').toBe(true);
		down('row', { isPrimary: false });
		expect(heard(), 'second finger').toBe(true);
		down('row', { button: 2 });
		expect(heard(), 'right button').toBe(true);
	});

	it('goes by when the finger lifted, not by when a busy page hears of it', () => {
		vi.spyOn(performance, 'now').mockReturnValueOnce(1000).mockReturnValue(1600);
		tapOnlyCloses(get('menu'));
		down('row');
		expect(heard()).toBe(false);
		vi.restoreAllMocks();
	});

	it('goes by the finger also where the click is dated later, as Firefox does on a busy page', () => {
		tapOnlyCloses(get('menu'));
		down('row');
		expect(heard({ timeStamp: 1705 })).toBe(false);
		down('row');
		send('pointerup', { isPrimary: false, timeStamp: 1705 });
		expect(heard(), 'a second finger lifted late').toBe(false);
	});

	it('lets through a click the page makes itself, and still stops the tap', () => {
		tapOnlyCloses(get('menu'));
		down('row');
		expect(heard({ isTrusted: false })).toBe(true);
		expect(heard()).toBe(false);
	});

	it('lets the second of two quick taps through, before the app knows that the menu closed', () => {
		tapOnlyCloses(get('menu'));
		down('row');
		get('menu').classList.remove(':popover-open');
		expect(heard()).toBe(false);
		down('row');
		expect(heard()).toBe(true);
	});

	it('says so to what answers to the press before the click, a video for one', () => {
		const up = (timeStamp = 1080) => {
			send('pointerup', { isPrimary: true, timeStamp });
			return tapsBeside();
		};
		down('row');
		expect(up(), 'no menu open').toBe(false);
		const closed = tapOnlyCloses(get('menu'));
		down('row');
		closed();
		expect(up(), 'beside a menu, closed by the press').toBe(true);
		send('click', { isTrusted: true, preventDefault() {}, stopImmediatePropagation() {} });
		expect(tapsBeside(), 'once it has been clicked').toBe(false);
		tapOnlyCloses(get('menu'));
		down('item');
		expect(up(), 'in the menu').toBe(false);
		down('row');
		expect(up(1700), 'held').toBe(false);
	});

	it('looks at the surface opened last, and at the one beneath once that has closed', () => {
		const outer = tapOnlyCloses(get('menu'));
		const inner = tapOnlyCloses(get('inner'));
		down('item');
		expect(heard()).toBe(false);
		inner();
		down('item');
		expect(heard()).toBe(true);
		outer();
		down('row');
		expect(heard()).toBe(true);
	});
});
