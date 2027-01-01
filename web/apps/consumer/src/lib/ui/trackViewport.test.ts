import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { movesDown, onViewportChange, pinched, trackViewportMetrics } from './viewport.ts';

/** A phone on its side in Firefox 136: 222 px, of which the keyboard leaves 27. */
const KEYBOARD = 27;
const WHOLE = 209;

class View extends EventTarget {
	width = 700;
	height = KEYBOARD;
	offsetTop = 0;
	offsetLeft = 0;
	pageTop = 0;
	scale = 1;
}

/** Node removes no listener that was added with a plain `true`; browsers do. */
class Page extends EventTarget {
	override removeEventListener(type: string, listener: EventListener | null, capture?: unknown) {
		super.removeEventListener(type, listener, { capture: capture === true });
	}
}

let view: View;
let page: EventTarget;
let said: Map<string, string>;
let stop: () => void;
/** What the page's root is marked with. */
let marks: Set<string>;
/** How high the page is laid out, and what tells that this changed. */
let laidOut: number;
let layoutChanged: () => void;

beforeEach(() => {
	vi.useFakeTimers();
	view = new View();
	page = new Page();
	said = new Map();
	marks = new Set();
	laidOut = 222;
	const probe = {
		isConnected: true,
		style: {},
		setAttribute() {},
		remove() {},
		getBoundingClientRect: () => ({ height: laidOut })
	};
	vi.stubGlobal(
		'window',
		Object.assign(page, { visualViewport: view, innerHeight: 222, scrollY: 0 })
	);
	vi.stubGlobal('navigator', { vendor: '' });
	layoutChanged = () => {};
	vi.stubGlobal(
		'ResizeObserver',
		class {
			constructor(private tell: () => void) {}
			observe(what: unknown) {
				if (what === probe) layoutChanged = this.tell;
			}
			disconnect() {
				layoutChanged = () => {};
			}
		}
	);
	vi.stubGlobal('HTMLElement', class {});
	vi.stubGlobal('document', {
		activeElement: null,
		body: { appendChild() {} },
		querySelector: () => null,
		createElement: () => probe,
		documentElement: {
			clientWidth: 700,
			clientHeight: 998,
			hasAttribute: (name: string) => marks.has(name),
			toggleAttribute: (name: string, on: boolean) => (on ? marks.add(name) : marks.delete(name)),
			removeAttribute: (name: string) => marks.delete(name),
			style: { setProperty: (name: string, value: string) => void said.set(name, value) }
		}
	});
	vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 16));
	vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
	stop = trackViewportMetrics();
});

afterEach(() => {
	stop();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it('says while two fingers have enlarged the page, and no longer', () => {
	/** What the browser tells of a page laid out 700 px wide. */
	const zoom = (scale: number, width: number) => {
		Object.assign(view, { scale, width });
		view.dispatchEvent(new Event('resize'));
		vi.advanceTimersByTime(20);
		return pinched();
	};
	expect(pinched()).toBe(false);
	expect(zoom(2, 350)).toBe(true);
	expect(zoom(1.01, 693)).toBe(false);
	// Safari 18.6 at a page zoom of 200%: the page is laid out as wide as what is seen of it.
	expect(zoom(2, 700)).toBe(false);
	expect(zoom(3, 233)).toBe(true);
	expect(zoom(1, 700)).toBe(false);
	// A finger that comes down before the next frame, which sets the mark.
	Object.assign(view, { scale: 2, width: 350 });
	expect([pinched(), marks.has('data-pinched')]).toEqual([true, false]);
	Object.assign(view, { scale: 1, width: 700 });
});

it('leaves the finger to a page of which the browser shows only a part by itself', () => {
	/** What Firefox tells of its desktop site: laid out 700 px wide here, at a scale of 1. */
	const shown = (width: number, scale = 1) => {
		Object.assign(view, { scale, width });
		view.dispatchEvent(new Event('scroll'));
		vi.advanceTimersByTime(20);
		return [pinched(), marks.has('data-pinched')];
	};
	expect(shown(604)).toEqual([true, true]);
	expect(shown(604, 0.9)).toEqual([true, true]);
	// A pull refreshes from the page's top, and elsewhere brings what is above.
	expect(movesDown()).toBe(false);
	view.offsetTop = 93;
	expect(movesDown()).toBe(true);
	view.offsetTop = 0;
	// All of it, and all but the room of a scrollbar.
	expect(shown(700, 0.86)).toEqual([false, false]);
	expect(shown(685)).toEqual([false, false]);
});

it('says how high the window is for what is fixed, as the browser’s bar folds and with the keyboard up', () => {
	expect(said.get('--fixed-height')).toBe('222px');
	laidOut = 318;
	page.dispatchEvent(new Event('resize'));
	vi.advanceTimersByTime(20);
	expect(said.get('--fixed-height')).toBe('318px');
	expect(said.get('--vv-height')).toBe('27px');
});

it('marks the page in Firefox on Android, whatever it says of its pointer, and in no other', () => {
	const marked = (vendor: string, orientation?: number) => {
		stop();
		vi.stubGlobal('navigator', { vendor });
		Object.assign(window, { orientation });
		stop = trackViewportMetrics();
		return marks.has('data-firefox-android');
	};
	expect(marked('', 0)).toBe(true);
	expect(marked('', undefined)).toBe(false);
	expect(marked('Google Inc.', 0)).toBe(false);
	expect(marked('Apple Computer, Inc.', 90)).toBe(false);
});

it('does not believe a part wider than the window: Firefox 115 after a tablet was turned upright', () => {
	const turned = () => {
		Object.assign(window, { innerHeight: 1047, innerWidth: 700 });
		laidOut = 998;
		page.dispatchEvent(new Event('resize'));
		vi.advanceTimersByTime(20);
		return ['--vv-height', '--vv-bottom', '--chrome-bottom'].map((name) => said.get(name));
	};
	// Moved as well: what Safari does with a zoomed page is not looked for here.
	Object.assign(view, { width: 1109, height: 631, offsetTop: 100 });
	expect(turned()).toEqual(['998px', '0px', '0px']);
	expect(said.get('--vv-top')).toBe('0px');
	// The keyboard on the tablet's side: the window is smaller, the part and what is fixed are not.
	Object.assign(view, { width: 700, height: 631, offsetTop: 0 });
	Object.assign(document.documentElement, { clientHeight: 255 });
	Object.assign(window, { innerHeight: 303 });
	laidOut = 631;
	page.dispatchEvent(new Event('resize'));
	vi.advanceTimersByTime(20);
	expect(['--vv-height', '--vv-bottom'].map((name) => said.get(name))).toEqual(['255px', '376px']);
	Object.assign(document.documentElement, { clientHeight: 998 });
	// As wide as the page again, a keyboard counts as ever.
	Object.assign(view, { width: 700, offsetTop: 0 });
	expect(turned()).toEqual(['631px', '367px', '0px']);
});

it('follows a height the browser changes before it tells of it', () => {
	expect(said.get('--vv-height')).toBe('27px');
	page.dispatchEvent(new Event('focusout'));
	vi.advanceTimersByTime(500);
	expect(said.get('--vv-height')).toBe('27px');
	// Firefox 136: from here to its event the page went by the keyboard that had gone.
	view.height = WHOLE;
	vi.advanceTimersByTime(120);
	expect(said.get('--vv-height')).toBe('209px');
	expect(said.get('--vv-bottom')).toBe('13px');
	expect(said.get('--chrome-bottom')).toBe('13px');
});

it('follows a page laid out above the keyboard after the browser’s last event', () => {
	// Firefox on iOS 27.2: its events come with the page still laid out over the whole window.
	Object.assign(window, { innerHeight: 670 });
	laidOut = 670;
	view.height = 471;
	view.dispatchEvent(new Event('resize'));
	vi.advanceTimersByTime(20);
	expect(said.get('--vv-bottom')).toBe('199px');
	laidOut = 471;
	layoutChanged();
	vi.advanceTimersByTime(20);
	expect(said.get('--vv-bottom')).toBe('0px');
	expect(said.get('--vv-height')).toBe('471px');
});

it('follows one that changes 0.9 s after the field was left', () => {
	page.dispatchEvent(new Event('focusout'));
	vi.advanceTimersByTime(900);
	view.height = WHOLE;
	vi.advanceTimersByTime(120);
	expect(said.get('--vv-height')).toBe('209px');
});

it('follows a keyboard that comes, goes and comes back long after the field had the focus', () => {
	const field = { matches: (css: string) => css.split(', ').includes('input') };
	Object.assign(document, { activeElement: field });
	page.dispatchEvent(new Event('focusin'));
	for (const height of [WHOLE, KEYBOARD, WHOLE]) {
		vi.advanceTimersByTime(4000);
		view.height = height;
		vi.advanceTimersByTime(120);
		expect(said.get('--vv-height')).toBe(`${height}px`);
	}
	// Until the field is left, and no longer.
	Object.assign(document, { activeElement: { matches: () => false } });
	page.dispatchEvent(new Event('focusout'));
	vi.advanceTimersByTime(2000);
	expect(vi.getTimerCount()).toBe(0);
});

it('starts the wait again as the focus goes on to another field', () => {
	page.dispatchEvent(new Event('focusout'));
	vi.advanceTimersByTime(1100);
	page.dispatchEvent(new Event('focusin'));
	vi.advanceTimersByTime(1000);
	view.height = WHOLE;
	vi.advanceTimersByTime(120);
	expect(said.get('--vv-height')).toBe('209px');
});

it('gives the event in the browser’s place, for all who wait for it', () => {
	const heard = vi.fn();
	view.addEventListener('resize', heard);
	page.dispatchEvent(new Event('focusin'));
	vi.advanceTimersByTime(300);
	expect(heard).not.toHaveBeenCalled();
	view.height = WHOLE;
	vi.advanceTimersByTime(400);
	expect(heard).toHaveBeenCalledTimes(1);
});

it.each([
	['Safari', 'Apple Computer, Inc.'],
	['Chrome', 'Google Inc.']
])('leaves it to %s, which tells in time', (_, vendor) => {
	stop();
	vi.stubGlobal('navigator', { vendor });
	stop = trackViewportMetrics();
	page.dispatchEvent(new Event('focusout'));
	vi.advanceTimersByTime(200);
	// A height only passed through, without an event: nobody takes it for the one that stays.
	view.height = 150;
	vi.advanceTimersByTime(5000);
	expect(said.get('--vv-height')).toBe('27px');
	expect(vi.getTimerCount()).toBe(0);
});

it('bothers nobody while nothing changes, and stops looking', () => {
	const heard = vi.fn();
	const off = onViewportChange(heard);
	page.dispatchEvent(new Event('focusout'));
	vi.advanceTimersByTime(300);
	heard.mockClear();
	vi.advanceTimersByTime(5000);
	expect(heard).not.toHaveBeenCalled();
	expect(vi.getTimerCount()).toBe(0);
	off();
});

it('leaves no timer behind', () => {
	page.dispatchEvent(new Event('focusout'));
	stop();
	expect(vi.getTimerCount()).toBe(0);
});
