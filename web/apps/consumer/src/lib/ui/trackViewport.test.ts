import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { onViewportChange, trackViewportMetrics } from './viewport.ts';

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

beforeEach(() => {
	vi.useFakeTimers();
	view = new View();
	page = new Page();
	said = new Map();
	const probe = {
		isConnected: true,
		style: {},
		setAttribute() {},
		remove() {},
		getBoundingClientRect: () => ({ height: 222 })
	};
	vi.stubGlobal(
		'window',
		Object.assign(page, { visualViewport: view, innerHeight: 222, scrollY: 0 })
	);
	vi.stubGlobal('navigator', { vendor: '' });
	vi.stubGlobal('HTMLElement', class {});
	vi.stubGlobal('document', {
		activeElement: null,
		body: { appendChild() {} },
		createElement: () => probe,
		documentElement: {
			clientWidth: 700,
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
