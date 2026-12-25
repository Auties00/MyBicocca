import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const page = vi.hoisted(() => ({ url: { pathname: '/services/exams' } }));
vi.mock('$app/state', () => ({ page }));

/** A page whose title ends 100 px down, at the top; what the observer is told is up to the test. */
async function open({ inBar = false } = {}) {
	const at = { scrolled: 0 };
	let told = () => {};
	const doc = new EventTarget();
	vi.stubGlobal('document', Object.assign(doc, { documentElement: {} }));
	vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '56px' }));
	vi.stubGlobal(
		'IntersectionObserver',
		class {
			constructor(run: () => void) {
				told = run;
			}
			observe() {}
			disconnect() {}
		}
	);
	const { PageChrome } = await import('./pageChrome.svelte.ts');
	const chrome = new PageChrome();
	const read = vi.fn(() => ({ height: 40, bottom: 100 - at.scrolled }));
	const heading = { isConnected: true, getBoundingClientRect: read } as unknown as HTMLElement;
	const content = vi.fn(() => ({ title: 'Appelli', inBar }));
	let leave: void | (() => void);
	const close = $effect.root(() => {
		leave = chrome.watchHeading(content)(heading);
	});
	flushSync();
	return {
		chrome,
		read,
		content,
		/** The page scrolled there, the observer telling of it or not. */
		scroll(to: number, { observed = false } = {}) {
			at.scrolled = to;
			doc.dispatchEvent(new Event('scroll'));
			if (observed) told();
		},
		leave() {
			leave?.();
			close();
		}
	};
}

describe("the page's title in the top bar", () => {
	beforeEach(() => void (page.url.pathname = '/services/exams'));
	afterEach(() => void vi.unstubAllGlobals());

	it('leaves it when the page springs back and the observer says nothing', async () => {
		const { chrome, scroll } = await open();
		scroll(194, { observed: true });
		expect(chrome.header.collapsed).toBe(true);
		scroll(2);
		expect(chrome.header).toMatchObject({ collapsed: false, title: 'Appelli' });
	});

	it("is not read as the page scrolls where the bar always has it, nor for another page's", async () => {
		const phone = await open({ inBar: true });
		phone.read.mockClear();
		phone.scroll(194);
		expect(phone.read).not.toHaveBeenCalled();

		const { chrome, scroll } = await open();
		page.url.pathname = '/services';
		scroll(194);
		expect(chrome.header).toMatchObject({ collapsed: false, path: '/services/exams' });
	});

	it('waits for a scroll position being restored', async () => {
		const { chrome, scroll } = await open();
		const release = chrome.holdScrollRestore();
		scroll(194);
		expect(chrome.header.collapsed).toBe(false);
		release();
		scroll(194);
		expect(chrome.header.collapsed).toBe(true);
	});

	it('is no longer asked for once the page is gone', async () => {
		const { content, scroll, leave } = await open();
		leave();
		content.mockClear();
		scroll(194);
		expect(content).not.toHaveBeenCalled();
	});
});

it('leaves the offline notice to the page while any of its parts shows its own', async () => {
	const { chrome, leave } = await open();
	const composer = chrome.holdOfflineNotice();
	const next = chrome.holdOfflineNotice();
	composer();
	composer();
	expect(chrome.ownOfflineNotice).toBe(true);
	next();
	expect(chrome.ownOfflineNotice).toBe(false);
	leave();
	vi.unstubAllGlobals();
});

it('fills the window for the page that asks last to leave, the map’s way before the calendar’s', async () => {
	const { chrome, leave } = await open();
	const calendar = chrome.holdFill('page');
	expect(chrome.fill).toBe('page');
	// The next page is mounted before the one it replaces has gone.
	const map = chrome.holdFill('viewport');
	expect(chrome.fill).toBe('viewport');
	calendar();
	calendar();
	expect(chrome.fill).toBe('viewport');
	const again = chrome.holdFill('page');
	map();
	expect(chrome.fill).toBe('page');
	again();
	expect(chrome.fill).toBeUndefined();
	leave();
	vi.unstubAllGlobals();
});
