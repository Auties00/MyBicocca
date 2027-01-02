import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onReturn, openPendingTab } from './externalTab.ts';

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

describe('openPendingTab', () => {
	it('goes to the address in the tab the click opened, and says so', () => {
		const tab = { opener: win as unknown, closed: false, location: { href: '' } };
		Object.assign(win, { open: () => tab });
		expect(openPendingTab().go('https://example.org/')).toBe(true);
		expect(tab).toMatchObject({ opener: null, location: { href: 'https://example.org/' } });
	});

	it('says that there is none, blocked or closed meanwhile, and opens nothing late', () => {
		const open = vi.fn<() => object | null>(() => null);
		Object.assign(win, { open });
		expect(openPendingTab().go('https://example.org/')).toBe(false);
		const tab = { closed: false, location: { href: '' } };
		open.mockReturnValue(tab);
		const pending = openPendingTab();
		tab.closed = true;
		expect(pending.go('https://example.org/')).toBe(false);
		expect(tab.location.href).toBe('');
		expect(open).toHaveBeenCalledTimes(2);
	});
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
