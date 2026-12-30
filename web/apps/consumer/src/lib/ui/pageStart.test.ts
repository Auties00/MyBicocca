import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepPageScroll } from './pageScroll.ts';
import { keepToStart } from './pageStart.ts';

/* No page here: what the helper asks of the element in use. */
class Element {}
class Input extends Element {
	type = 'text';
	isContentEditable = false;
}
class Other {}

/** A window as the helper sees it. iOS moves the page by itself: `scrollY` is set without an event. */
function fakeWindow(innerHeight: number) {
	const listeners = new Map<string, Set<(event: unknown) => void>>();
	const win = {
		innerHeight,
		scrollX: 0,
		scrollY: 0,
		document: {
			activeElement: null as unknown,
			documentElement: { scrollWidth: 390, clientWidth: 390, scrollHeight: 797, clientHeight: 797 }
		},
		location: { href: 'https://app/login' },
		performance: { now: () => Date.now() },
		addEventListener: (type: string, listener: () => void) => {
			if (!listeners.has(type)) listeners.set(type, new Set());
			listeners.get(type)!.add(listener);
		},
		removeEventListener: (type: string, listener: () => void) =>
			listeners.get(type)?.delete(listener),
		scrollTo: vi.fn(({ left, top }: { left: number; top: number }) => {
			win.scrollX = left;
			win.scrollY = Math.max(0, top);
		}),
		fire: (type: string, event: unknown = {}) =>
			listeners.get(type)?.forEach((listener) => listener(event)),
		size: (height: number, width = 390) => {
			win.innerHeight = height;
			win.document.documentElement.clientWidth = width;
			win.fire('resize');
		},
		heard: (): number => [...listeners.values()].reduce((sum, set) => sum + set.size, 0)
	};
	return win;
}

let win: ReturnType<typeof fakeWindow>;
let stop: () => void;
const start = (height: number) => {
	win = fakeWindow(height);
	stop = keepToStart(win as unknown as Window);
};
const pass = (ms: number) => vi.advanceTimersByTime(ms);
const finger = (type: string, fingers: number) => win.fire(type, { touches: { length: fingers } });

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('HTMLElement', Element);
	vi.stubGlobal('HTMLInputElement', Input);
	vi.stubGlobal('HTMLTextAreaElement', Other);
	vi.stubGlobal('HTMLSelectElement', Other);
});
afterEach(() => {
	stop();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('a page that iOS leaves above its start as its bars go', () => {
	it.each([
		[667, 797],
		[764, 894],
		[682, 812]
	])('is put back: a window of %i that grows to %i, the page at -54', (from, to) => {
		start(from);
		win.scrollY = -54;
		win.size(to);
		pass(200);
		expect(win.scrollY).toBe(0);
		expect(win.scrollTo).toHaveBeenCalledExactlyOnceWith({ left: 0, top: 0, behavior: 'instant' });
	});

	/* As logged on a simulated iPhone, iOS 26.5: 764 high with the bars, 894 without. */
	it('is put back though the page is enlarged for a moment as the window grows', () => {
		start(764);
		win.scrollY = -54;
		/* Told 818 high at first. How wide was not measured: here as if the page were narrower by 1.17. */
		win.size(818, 333);
		pass(68);
		win.innerHeight = 894;
		win.document.documentElement.clientWidth = 390;
		pass(100);
		expect(win.scrollY).toBe(0);
	});

	/* Not seen: after one call iOS 26.5 told -54 once more, for 10 to 21 ms, and then 0 by itself. */
	it('and again, should iOS move it once more', () => {
		start(667);
		win.scrollY = -54;
		win.size(797);
		pass(200);
		win.scrollY = -54;
		pass(200);
		expect(win.scrollY).toBe(0);
	});

	it('also where iOS moves it only after the window grew', () => {
		start(667);
		win.size(797);
		pass(500);
		win.scrollY = -54;
		pass(200);
		expect(win.scrollY).toBe(0);
	});

	it('and stays there with a sheet open, whose page keeps its scroll', () => {
		start(667);
		win.scrollY = -54;
		win.size(797);
		const release = keepPageScroll(win as unknown as Window);
		pass(2000);
		expect(win.scrollY).toBe(0);
		release();
		expect(win.scrollY).toBe(0);
	});

	it('not while a finger is on it, but once it has gone', () => {
		start(667);
		finger('touchstart', 1);
		win.scrollY = -54;
		win.size(797);
		pass(300);
		expect(win.scrollTo).not.toHaveBeenCalled();
		finger('touchend', 0);
		pass(200);
		expect(win.scrollY).toBe(0);
	});
});

describe('a finger whose touchend never comes, what it pressed being gone', () => {
	it('counts as lifted with its pointerup', () => {
		start(667);
		finger('touchstart', 1);
		win.fire('pointerup');
		win.scrollY = -54;
		win.size(797);
		pass(200);
		expect(win.scrollY).toBe(0);
	});
});

describe('leaves alone', () => {
	it('a page pulled down, whose window stays as high', () => {
		start(797);
		win.scrollY = -54;
		win.size(797);
		pass(2000);
		expect(win.scrollTo).not.toHaveBeenCalled();
	});

	it('a page above its start as the bars come and the window gets lower', () => {
		start(797);
		win.scrollY = -54;
		win.size(667);
		pass(2000);
		expect(win.scrollTo).not.toHaveBeenCalled();
	});

	it('a page that bounces back as the window grows', () => {
		start(667);
		win.size(797);
		for (const at of [-54, -40, -27, -15, -6, -1, 0]) {
			win.scrollY = at;
			pass(50);
		}
		pass(2000);
		expect(win.scrollTo).not.toHaveBeenCalled();
	});

	it('a page scrolled down: 54 as the bars come, or anywhere as they go', () => {
		start(797);
		win.scrollY = 54;
		win.size(667);
		pass(2000);
		win.size(797);
		pass(2000);
		expect(win.scrollY).toBe(54);
		expect(win.scrollTo).not.toHaveBeenCalled();
	});

	it('the page as the keyboard goes, a field still in use', () => {
		start(598);
		win.document.activeElement = new Input();
		win.scrollY = -54;
		win.size(812);
		pass(2000);
		expect(win.scrollTo).not.toHaveBeenCalled();
	});

	it.each([0, 120])('a phone turned upright, its page at %i', (at) => {
		start(390);
		win.scrollY = at;
		win.size(797, 360);
		pass(2000);
		expect(win.scrollY).toBe(at);
		expect(win.scrollTo).not.toHaveBeenCalled();
	});

	it('everything once stopped', () => {
		start(667);
		win.size(797);
		stop();
		win.scrollY = -54;
		pass(2000);
		expect(win.scrollTo).not.toHaveBeenCalled();
		expect(win.heard()).toBe(0);
	});
});
