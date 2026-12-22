import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onReturn } from './externalTab.ts';

let page: EventTarget & { visibilityState: DocumentVisibilityState };
let win: EventTarget;

beforeEach(() => {
	vi.useFakeTimers();
	page = Object.assign(new EventTarget(), {
		visibilityState: 'visible' as DocumentVisibilityState
	});
	win = new EventTarget();
	vi.stubGlobal('document', page);
	vi.stubGlobal('window', win);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('onReturn', () => {
	it('ignores the focus change of the tab opening, then fires once on the way back', () => {
		const fn = vi.fn();
		onReturn(fn);
		win.dispatchEvent(new Event('focus'));
		expect(fn).not.toHaveBeenCalled();

		vi.advanceTimersByTime(500);
		page.visibilityState = 'hidden';
		page.dispatchEvent(new Event('visibilitychange'));
		expect(fn).not.toHaveBeenCalled();

		page.visibilityState = 'visible';
		page.dispatchEvent(new Event('visibilitychange'));
		win.dispatchEvent(new Event('focus'));
		expect(fn).toHaveBeenCalledOnce();
	});

	it('does nothing once cancelled', () => {
		const fn = vi.fn();
		const cancel = onReturn(fn);
		vi.advanceTimersByTime(500);
		cancel();
		win.dispatchEvent(new Event('focus'));
		expect(fn).not.toHaveBeenCalled();
	});
});
