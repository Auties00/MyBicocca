import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepPageScroll } from './pageScroll.ts';

/** A window as the helper sees it: its scroll, its address and its events. */
function fakeWindow() {
	const listeners = new Map<string, Set<() => void>>();
	const win = {
		scrollX: 0,
		scrollY: 120,
		document: {
			documentElement: { scrollWidth: 400, clientWidth: 400, scrollHeight: 2000, clientHeight: 800 }
		},
		visualViewport: { width: 400, height: 800 },
		location: { href: 'https://app/calendar' },
		performance: { now: () => Date.now() },
		addEventListener: (type: string, listener: () => void) => {
			if (!listeners.has(type)) listeners.set(type, new Set());
			listeners.get(type)!.add(listener);
		},
		removeEventListener: (type: string, listener: () => void) =>
			listeners.get(type)?.delete(listener),
		scrollTo: vi.fn(({ left, top }: { left: number; top: number }) => {
			win.scrollX = left;
			win.scrollY = top;
		}),
		fire: (type: string) => listeners.get(type)?.forEach((listener) => listener())
	};
	return win;
}

let win: ReturnType<typeof fakeWindow>;
beforeEach(() => {
	vi.useFakeTimers();
	win = fakeWindow();
});
afterEach(() => vi.useRealTimers());

describe('keepPageScroll', () => {
	it('puts the scroll back after the screen turns twice and cuts it down (iOS 15.5)', () => {
		const stop = keepPageScroll(win as unknown as Window);
		for (let turn = 0; turn < 2; turn++) {
			win.fire('orientationchange');
			win.scrollY = 0;
			win.fire('scroll');
			win.fire('resize');
			vi.advanceTimersByTime(1000);
		}
		expect(win.scrollY).toBe(120);
		stop();
		expect(win.scrollY).toBe(120);
	});

	it('gives it back as the dialog closes, if a change of size came while it was open', () => {
		const stop = keepPageScroll(win as unknown as Window);
		win.fire('resize');
		win.scrollY = 0;
		stop();
		expect(win.scrollY).toBe(120);
	});

	it("keeps a scroll of the person's, and does nothing when the window kept its size", () => {
		const stop = keepPageScroll(win as unknown as Window);
		vi.advanceTimersByTime(2000);
		win.scrollY = 300;
		win.fire('scroll');
		stop();
		expect(win.scrollTo).not.toHaveBeenCalled();
		expect(win.scrollY).toBe(300);
	});

	it('writes no further than the page scrolls, and gives the place back once it does (iPad, iOS 15.5)', () => {
		const page = win.document.documentElement;
		win.scrollY = 45;
		const stop = keepPageScroll(win as unknown as Window);
		/* Upright all of the page fits, and the browser puts it at its top by itself. */
		page.scrollHeight = page.clientHeight;
		win.fire('orientationchange');
		win.scrollY = 0;
		win.fire('scroll');
		win.fire('resize');
		vi.advanceTimersByTime(1000);
		expect(win.scrollTo).not.toHaveBeenCalled();
		page.scrollHeight = page.clientHeight + 45;
		win.fire('resize');
		vi.advanceTimersByTime(1000);
		expect(win.scrollY).toBe(45);
		page.scrollHeight = page.clientHeight + 30;
		stop();
		expect(win.scrollY).toBe(30);
	});

	it.each([
		['a page that all fits', 800, 135],
		['a long page at its end', 2000, 1335]
	])('leaves %s where Safari moved it over the keyboard', (_page, height, place) => {
		win.document.documentElement.scrollHeight = height;
		win.visualViewport.height = 464;
		win.scrollY = place;
		const stop = keepPageScroll(win as unknown as Window);
		win.fire('resize');
		vi.advanceTimersByTime(1000);
		stop();
		expect(win.scrollTo).not.toHaveBeenCalled();
	});

	it('keeps a place at the very end to its fraction of a pixel', () => {
		win.scrollY = 1200.33;
		const stop = keepPageScroll(win as unknown as Window);
		win.fire('resize');
		win.scrollY = 0;
		stop();
		expect(win.scrollY).toBe(1200.33);
	});

	it('leaves the scroll of a page the dialog navigated to alone', () => {
		const stop = keepPageScroll(win as unknown as Window);
		win.fire('resize');
		win.location.href = 'https://app/services';
		win.scrollY = 0;
		vi.advanceTimersByTime(1000);
		stop();
		expect(win.scrollTo).not.toHaveBeenCalled();
	});
});
