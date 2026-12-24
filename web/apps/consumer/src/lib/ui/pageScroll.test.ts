import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepPageScroll } from './pageScroll.ts';

/** A window as the helper sees it: its scroll, its address and its events. */
function fakeWindow() {
	const listeners = new Map<string, Set<() => void>>();
	const win = {
		scrollX: 0,
		scrollY: 120,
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
