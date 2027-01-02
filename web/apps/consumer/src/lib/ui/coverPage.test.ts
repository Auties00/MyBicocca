import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { coverPage } from './coverPage.ts';

type Listener = (event: object) => void;
class FakeElement {
	isConnected = true;
	scrollHeight = 0;
	clientHeight = 0;
	focus() {
		(document as { activeElement: unknown }).activeElement = this;
	}
	blur() {
		(document as { activeElement: unknown }).activeElement = null;
	}
	contains() {
		return false;
	}
}
class FakeDialog extends FakeElement {
	children: FakeSaid[] = [];
	/** Its control marked for the focus. */
	marked?: FakeElement;
	querySelectorAll() {
		return this.marked ? [Object.assign(this.marked, { closest: () => this })] : [];
	}
	open = false;
	closed?: () => void;
	addEventListener(_: string, listener: () => void) {
		this.closed = listener;
	}
	removeEventListener() {
		this.closed = undefined;
	}
	append(said: FakeSaid) {
		this.children.push(said);
		said.remove = () => (this.children = this.children.filter((child) => child !== said));
	}
}
class FakeSaid extends FakeElement {
	dataset = {};
	textContent = '';
	isConnected = true;
	remove = () => {};
	setAttribute() {}
}
class FakeKey {}

/** What the page's own listeners would hear of an event: whether it goes on, and whether it still acts. */
function send(listeners: Map<string, Listener>, type: string, event: object = {}, base = {}) {
	const heard = { goesOn: true, acts: true };
	const sent = Object.assign(Object.create(base) as object, {
		type,
		target: new FakeElement(),
		isTrusted: true,
		cancelable: true,
		stopImmediatePropagation: () => (heard.goesOn = false),
		preventDefault: () => (heard.acts = false),
		...event
	});
	listeners.get(type)?.(sent);
	return heard;
}

describe('the page under the message to turn the phone', () => {
	const listeners = new Map<string, Listener>();
	const marks = new Set<string>();
	let uncover: () => void;
	let open: FakeDialog[];
	let fades: { transitionProperty?: string; finish: () => void }[];
	let changed: (changes: object[]) => void;
	let unmarked: () => void;
	const message = new FakeElement();
	/* Beside an open modal dialog nothing takes the focus. */
	message.focus = () => {
		if (open.length === 0) FakeElement.prototype.focus.call(message);
	};

	beforeEach(() => {
		vi.stubGlobal('window', {
			addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
			removeEventListener: (type: string) => listeners.delete(type)
		});
		vi.stubGlobal('document', {
			activeElement: null,
			querySelectorAll: () => open,
			getAnimations: () => fades,
			createElement: () => new FakeSaid(),
			documentElement: {
				setAttribute: (name: string) => marks.add(name),
				removeAttribute: (name: string) => {
					marks.delete(name);
					unmarked();
				}
			}
		});
		vi.stubGlobal('HTMLElement', FakeElement);
		vi.stubGlobal('HTMLDialogElement', FakeDialog);
		vi.stubGlobal('KeyboardEvent', FakeKey);
		vi.stubGlobal('Node', FakeElement);
		vi.stubGlobal(
			'MutationObserver',
			class {
				constructor(told: typeof changed) {
					changed = told;
				}
				observe() {}
				disconnect() {}
			}
		);
		open = [];
		fades = [];
		unmarked = () => {};
		uncover = coverPage(message as unknown as HTMLElement, 'Turn your phone.');
	});
	afterEach(() => vi.unstubAllGlobals());

	it.each(['pointerdown', 'mousedown', 'click', 'contextmenu'])('gets no %s', (type) => {
		expect(send(listeners, type)).toEqual({ goesOn: false, acts: false });
	});

	it("still clicks by itself, as a finished download's link does", () => {
		expect(send(listeners, 'click', { isTrusted: false })).toEqual({ goesOn: true, acts: true });
	});

	it('gets no key, but leaves Tab and the shortcuts to the browser', () => {
		const key = (event: object) => send(listeners, 'keydown', event, FakeKey.prototype);
		expect(key({ key: 'Escape' })).toEqual({ goesOn: false, acts: false });
		expect(key({ key: 'Tab' })).toEqual({ goesOn: false, acts: true });
		expect(key({ key: 'l', ctrlKey: true })).toEqual({ goesOn: false, acts: true });
	});

	it('keeps its dialog on Back, and hears of a file picker dismissed', () => {
		expect(send(listeners, 'cancel', { target: new FakeDialog() })).toEqual({
			goesOn: false,
			acts: false
		});
		expect(send(listeners, 'cancel')).toEqual({ goesOn: true, acts: true });
	});

	it('is said in a dialog that opens meanwhile, and by itself once that is gone', () => {
		expect(document.activeElement).toBe(message);
		const lock = new FakeDialog();
		open = [lock];
		changed([{ type: 'attributes', target: lock }]);
		expect(lock.children.map((said) => said.textContent)).toEqual(['Turn your phone.']);
		expect(document.activeElement).toBe(lock.children[0]);
		open = [];
		changed([{ type: 'attributes', target: lock }]);
		expect(lock.children).toEqual([]);
		expect(document.activeElement).toBe(message);
	});

	it('gives the focus back once a lock that came meanwhile is gone', () => {
		uncover();
		const field = new FakeElement();
		const pin = new FakeElement();
		const other = new FakeElement();
		const lock = new FakeDialog();
		lock.open = true;
		lock.marked = pin;
		field.focus = () => {
			if (!open.includes(lock)) FakeElement.prototype.focus.call(field);
		};
		field.focus();
		const back = coverPage(message as unknown as HTMLElement, 'Turn your phone.');
		open = [lock];
		back();
		expect(document.activeElement).toBe(pin);
		/* Closed by a second Escape, it comes straight back. */
		lock.closed?.();
		expect(document.activeElement).toBe(pin);
		open = [];
		lock.open = false;
		lock.closed?.();
		expect(document.activeElement).toBe(field);
		/* Only once: later the lock gives the focus back itself. */
		other.focus();
		lock.closed?.();
		expect(document.activeElement).toBe(other);
	});

	it('gives the focus back to a field whose dialog would fade in from hidden', () => {
		uncover();
		const field = new FakeElement();
		const own = { transitionProperty: 'visibility', finish: () => expect.unreachable() };
		const other = { transitionProperty: 'opacity', finish: () => expect.unreachable() };
		fades = [own];
		field.focus();
		const back = coverPage(message as unknown as HTMLElement, 'Turn your phone.');
		field.focus = () => {
			if (fades.length === 2) FakeElement.prototype.focus.call(field);
		};
		/* The dialog's begins as the mark goes, the one of its field as the dialog's ends. */
		const fade = (then: typeof fades) => ({
			transitionProperty: 'visibility',
			finish: () => (fades = then)
		});
		unmarked = () => (fades = [own, other, fade([own, other, fade([own, other])])]);
		back();
		expect(document.activeElement).toBe(field);
	});

	it('leaves a dialog that was open without the focus as it was', () => {
		uncover();
		const sheet = new FakeDialog();
		const field = new FakeElement();
		sheet.marked = field;
		open = [sheet];
		(document as { activeElement: unknown }).activeElement = null;
		coverPage(message as unknown as HTMLElement, 'Turn your phone.')();
		expect(document.activeElement).toBe(null);

		(document as { activeElement: unknown }).activeElement = null;
		open = [];
		const back = coverPage(message as unknown as HTMLElement, 'Turn your phone.');
		open = [sheet];
		back();
		expect(document.activeElement).toBe(field);
	});

	it('is free again once the phone stands upright', () => {
		expect(marks).toContain('data-phone-turned');
		uncover();
		expect(marks.size).toBe(0);
		expect(listeners.size).toBe(0);
	});
});
