import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** An iPhone of 390 by 640: with the keyboard up, and as Safari 27.2 leaves it without one. */
const WHOLE = 640;
const LOW = 216;

class Element extends EventTarget {
	isContentEditable = false;
	isConnected = false;
	style = { cssText: '' };
	tabIndex = 0;
	autocomplete = '';
	children: Element[] = [];
	constructor(
		readonly name = 'div',
		readonly parent?: Element
	) {
		super();
	}
	setAttribute() {}
	matches(selector: string) {
		return selector.split(/,\s*/).some((one) => one === this.name);
	}
	closest(selector: string): Element | null {
		return this.matches(selector) ? this : (this.parent?.closest(selector) ?? null);
	}
	append(child: Element) {
		child.isConnected = true;
		this.children.push(child);
		raised.push({ in: this.name });
	}
	remove() {
		this.isConnected = false;
	}
	focus(options?: FocusOptions) {
		if (refused) return;
		const before = active;
		focusOn(this);
		focused.push([this.name, options]);
		if (before !== this) before.dispatchEvent(new Event('blur'));
	}
	blur() {
		if (active !== this) return;
		active = body;
		this.dispatchEvent(new Event('blur'));
	}
}
class Field extends Element {
	type = 'text';
}

class View extends EventTarget {
	height = LOW;
	scale = 1;
}

let view: View;
let win: EventTarget & { scrollY: number };
let hasFocus: boolean;
let body: Element;
let active: Element;
let dialogs: Element[];
let raised: { in: string }[];
let focused: [string, FocusOptions | undefined][];
let refused: boolean;
const focusOn = (element: Element) => void (active = element);
let visibility: string;
/** The turn's message, and the page held under it a moment longer. */
let turned: { holding: boolean };
let stop: () => void;
let isRaiser: (element: Element | null) => boolean;

/** The browser, as it stands when the page starts. */
async function start({ vendor = 'Apple Computer, Inc.', side = 390 } = {}) {
	vi.resetModules();
	vi.doMock('./turnedPhone.svelte.ts', () => ({ phoneTurned: turned }));
	vi.stubGlobal('navigator', { vendor, platform: 'iPhone', userAgent: '' });
	win = Object.assign(new EventTarget(), {
		visualViewport: view,
		innerWidth: side,
		innerHeight: WHOLE,
		scrollY: 47,
		scrollTo: ({ top }: { top: number }) => void (win.scrollY = top),
		orientation: 0,
		screen: { width: side, height: 844, orientation: { type: 'portrait-primary', angle: 0 } }
	});
	vi.stubGlobal('window', win);
	vi.stubGlobal('innerWidth', side);
	vi.stubGlobal('innerHeight', WHOLE);
	const { followStuckHeight, raisesKeyboard } = await import('./stuckHeight.ts');
	isRaiser = raisesKeyboard as unknown as typeof isRaiser;
	stop = followStuckHeight();
}
const pass = (ms: number) => vi.advanceTimersByTime(ms);
const send = (type: string, more = {}) => win.dispatchEvent(Object.assign(new Event(type), more));
/** Safari's word: the keyboard has come for the field, and goes with it. */
function answer() {
	view.height = WHOLE;
	view.dispatchEvent(new Event('resize'));
}

beforeEach(() => {
	vi.useFakeTimers();
	view = new View();
	body = new Element('body');
	active = body;
	dialogs = [];
	raised = [];
	focused = [];
	refused = false;
	visibility = 'visible';
	hasFocus = true;
	turned = { holding: false };
	vi.stubGlobal('HTMLElement', Element);
	vi.stubGlobal('HTMLInputElement', Field);
	vi.stubGlobal('HTMLTextAreaElement', class {});
	vi.stubGlobal('HTMLSelectElement', class {});
	vi.stubGlobal('document', {
		body,
		get activeElement() {
			return active;
		},
		get visibilityState() {
			return visibility;
		},
		hasFocus: () => hasFocus,
		createElement: () => new Field('ours'),
		querySelectorAll: () => dialogs
	});
	stop = () => {};
});
afterEach(() => {
	stop();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it('raises the keyboard once for a height that stays low, until Safari says something of it', async () => {
	await start();
	pass(1000);
	expect(raised).toEqual([]);
	pass(500);
	expect(raised).toEqual([{ in: 'body' }]);
	expect(active.name).toBe('ours');
	pass(300);
	expect(active.name).toBe('ours');
	answer();
	expect(active).toBe(body);
	expect(body.children[0]?.isConnected).toBe(false);
	view.height = LOW;
	pass(20_000);
	// Once: what is still low is left until the next turn.
	expect(raised).toHaveLength(1);
	send('orientationchange');
	pass(1500);
	expect(raised).toHaveLength(2);
});

it('waits for a page that is still scrolling, however long', async () => {
	await start();
	for (let i = 0; i < 40; i++) {
		win.scrollY += 30;
		pass(250);
	}
	expect(raised).toEqual([]);
	pass(1300);
	expect(raised).toHaveLength(1);
	answer();
	expect(win.scrollY).toBe(47 + 40 * 30);
});

// A pointerup alone: what was pressed was gone, and its touchend with it.
it.each(['touchend', 'touchcancel', 'pointerup'])(
	'waits for the finger to leave: %s',
	async (type) => {
		await start();
		send('touchstart', { touches: [1] });
		pass(10_000);
		expect(raised).toEqual([]);
		send(type, { touches: [] });
		pass(1300);
		expect(raised).toHaveLength(1);
	}
);

it('still waits for the second finger where one is lifted', async () => {
	await start();
	send('touchstart', { touches: [1, 2] });
	send('pointerup');
	send('touchend', { touches: [2] });
	pass(10_000);
	expect(raised).toEqual([]);
});

it('says which field is its own, and only while it is there', async () => {
	await start();
	expect(isRaiser(null)).toBe(false);
	pass(1300);
	const field = active;
	expect(isRaiser(field)).toBe(true);
	expect(isRaiser(body)).toBe(false);
	answer();
	expect(isRaiser(field)).toBe(false);
});

it('leaves the field after ten seconds without a word', async () => {
	await start();
	pass(1300);
	expect(active.name).toBe('ours');
	pass(9900);
	expect(active.name).toBe('ours');
	pass(200);
	expect(active).toBe(body);
});

it.each([
	['back where Safari moved it for the field', false, 47],
	['where a finger took it', true, 150]
])('leaves the page %s', async (_, finger, place) => {
	await start();
	pass(1300);
	if (finger) send('touchstart', { touches: [1] });
	win.scrollY = 150;
	answer();
	expect(win.scrollY).toBe(place);
});

it('looks again in a page come back to', async () => {
	view.height = WHOLE;
	await start();
	pass(10_000);
	view.height = LOW;
	send('pageshow', { persisted: false });
	pass(3000);
	expect(raised).toEqual([]);
	send('pageshow', { persisted: true });
	pass(1500);
	expect(raised).toHaveLength(1);
});

it.each<[string, () => unknown]>([
	['the height is that of the bars', () => (view.height = 500)],
	['the page is enlarged', () => (view.scale = 2)],
	['the page is not in front', () => (visibility = 'hidden')],
	["Safari's own bar has the keyboard", () => (hasFocus = false)],
	['a field is in use', () => (active = new Field('input'))],
	['a frame has the focus', () => (active = new Element('iframe'))],
	['a menu has the focus', () => (active = new Element('[popover] *'))],
	['the page is still held after a turn', () => (turned.holding = true)],
	[
		'the phone lies on its side',
		() => {
			// iOS never turns the size, only the word for it.
			const screen = { width: 390, height: 844, orientation: { type: 'landscape-primary' } };
			Object.assign(win, { orientation: 90, screen });
		}
	]
])('does nothing where %s', async (_, set) => {
	await start();
	set();
	pass(10_000);
	expect(raised).toEqual([]);
});

it.each([{ vendor: 'Google Inc.' }, { side: 820 }])('does nothing for %o', async (browser) => {
	await start(browser);
	pass(10_000);
	expect(raised).toEqual([]);
});

it('counts the second anew where the height was right in between', async () => {
	await start();
	pass(1000);
	view.height = WHOLE;
	pass(250);
	view.height = LOW;
	pass(1000);
	expect(raised).toEqual([]);
	pass(500);
	expect(raised).toHaveLength(1);
});

it('gives the focus back to what had it in a dialog, with its ring only if it had one', async () => {
	const dialog = new Element('dialog[open]');
	const button = new Element('button', dialog);
	button.isConnected = true;
	active = button;
	dialogs = [new Element('dialog[open]'), dialog];
	await start();
	pass(1300);
	expect(dialog.children).toHaveLength(1);
	answer();
	expect(active).toBe(button);
	expect(focused.at(-1)).toEqual(['button', { preventScroll: true, focusVisible: false }]);
});

it('stands in the dialog on top where nothing has the focus', async () => {
	dialogs = [new Element('dialog[open]'), new Element('dialog[open]')];
	await start();
	pass(1300);
	expect(dialogs.map((d) => d.children.length)).toEqual([0, 1]);
});

it('leaves the focus where the user has taken it meanwhile', async () => {
	const button = new Element('button');
	button.isConnected = true;
	active = button;
	await start();
	pass(1300);
	const next = new Field('input');
	next.focus();
	expect(body.children[0]?.isConnected).toBe(false);
	answer();
	expect(active).toBe(next);
});

it('goes at once where the page may not take the focus', async () => {
	refused = true;
	await start();
	pass(1300);
	expect(raised).toHaveLength(1);
	expect(body.children[0]?.isConnected).toBe(false);
});

it('ends with the page', async () => {
	await start();
	pass(1300);
	stop();
	expect(active).toBe(body);
	send('orientationchange');
	pass(5000);
	expect(raised).toHaveLength(1);
});
