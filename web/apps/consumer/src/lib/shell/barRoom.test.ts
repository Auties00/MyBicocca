import { beforeEach, describe, expect, it, vi } from 'vitest';
import { askWindow } from '#lib/ui/leastWindow.ts';
import { stickyStrip } from '#lib/ui/stickyStrip.ts';
import { followBarRoom, KEYBOARD_LEAVES_MS, leaveTooLittle, REPIN_MARGIN } from './barRoom.ts';

// The parser's library loads here: on a busy PC that took longer than a hook may (11.6 s).
new DOMParser().parseFromString('<body></body>', 'text/html');

// A page of the test's own, laid out by hand (Node lays nothing out): its height, its bars', a line
// of its text; and the ResizeObserver, run by hand for what it observes.
const observed = new Map<Element, () => void>();
vi.stubGlobal(
	'ResizeObserver',
	class {
		run: () => void;
		constructor(run: () => void) {
			this.run = run;
		}
		observe(element: Element) {
			observed.set(element, this.run);
		}
		unobserve() {}
		disconnect() {}
	}
);
const resizes = new Set<() => void>();
vi.stubGlobal('window', {
	get innerWidth() {
		return layout.width;
	},
	addEventListener: (_: string, run: () => void) => resizes.add(run),
	removeEventListener: (_: string, run: () => void) => resizes.delete(run)
});
const layout = { page: 0, width: 360, line: 24, gap: 10, browserBar: 0 };
vi.stubGlobal('getComputedStyle', (element: Element) =>
	element === document.body
		? { lineHeight: `${layout.line}px` }
		: {
				marginBottom: `${layout.gap + layout.browserBar}px`,
				getPropertyValue: () => `${layout.browserBar}px`
			}
);

function sized(tag: string, height: number, attribute?: string) {
	const element = document.createElement(tag);
	if (attribute) element.setAttribute(attribute, '');
	let now = height;
	Object.defineProperty(element, 'offsetHeight', { configurable: true, get: () => now });
	document.body.append(element);
	return {
		element,
		grow: (to: number) => {
			now = to;
			observed.get(element)?.();
		}
	};
}
const topBar = (height = 56) => sized('header', height, 'data-shell-topbar');
const tabBar = () => sized('nav', 64, 'data-shell-tabbar');

let focused: Element | null;
/** What the document listens to a field losing the focus with (linkedom takes no Node event). */
const losses = new Set<() => void>();
const resize = (height: number) => {
	layout.page = height;
	resizes.forEach((run) => run());
};
const write = (type = 'text') => {
	focused = document.createElement('input');
	focused.setAttribute('type', type);
};
const leaveField = () => {
	focused = null;
	losses.forEach((run) => run());
};

/** Follows the page, and says how the bars stand now and how often it was told. */
function follow() {
	const told: boolean[] = [];
	return { ...followBarRoom((now) => told.push(now)), told, unpinned: () => told.at(-1) };
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('document', new DOMParser().parseFromString('<body></body>', 'text/html'));
	Object.defineProperty(document.documentElement, 'clientHeight', {
		configurable: true,
		get: () => layout.page
	});
	focused = null;
	Object.defineProperty(document, 'activeElement', { configurable: true, get: () => focused });
	Object.assign(document, {
		addEventListener: (type: string, run: () => void) => type === 'focusout' && losses.add(run),
		removeEventListener: (_: string, run: () => void) => losses.delete(run)
	});
	observed.clear();
	losses.clear();
	resizes.clear();
	Object.assign(layout, { page: 0, width: 360, line: 24, gap: 10, browserBar: 0 });
});

describe('leaveTooLittle', () => {
	it('asks for three lines of the page’s text between the bars', () => {
		const bars = 130;
		expect(leaveTooLittle(false, { page: bars + 72, bars, line: 24 })).toBe(false);
		expect(leaveTooLittle(false, { page: bars + 71, bars, line: 24 })).toBe(true);
		expect(leaveTooLittle(false, { page: bars + 116, bars, line: 39 })).toBe(true);
	});

	it('takes some px more to pin them again', () => {
		const room = (between: number) => ({ page: 130 + between, bars: 130, line: 24 });
		expect(leaveTooLittle(true, room(72 + REPIN_MARGIN - 1))).toBe(true);
		expect(leaveTooLittle(true, room(72 + REPIN_MARGIN))).toBe(false);
	});
});

describe('followBarRoom', () => {
	it('unpins the bars of an iPhone SE on its side at 300%, not at 100%', () => {
		topBar();
		tabBar();
		layout.page = 125;
		expect(follow().told).toEqual([true]);
		layout.page = 375;
		expect(follow().told).toEqual([false]);
	});

	it('counts the tab bar with its gap', () => {
		// 72 + 56 + 64 = 192: pinned but for the 10 px under the tab bar.
		layout.page = 195;
		topBar();
		tabBar();
		expect(follow().unpinned()).toBe(true);
		layout.gap = 0;
		expect(follow().unpinned()).toBe(false);
	});

	it('counts the lines as tall as they are in large text', () => {
		layout.page = 230;
		topBar();
		tabBar();
		expect(follow().unpinned()).toBe(false);
		layout.line = 39;
		expect(follow().unpinned()).toBe(true);
	});

	it('follows the window, and does not flap at the limit', () => {
		layout.page = 202;
		topBar();
		tabBar();
		const bars = follow();
		for (const height of [201, 202, 201, 203, 225, 226, 225, 202]) resize(height);
		expect(bars.told).toEqual([false, true, false]);
		bars.stop();
		resize(125);
		expect(bars.unpinned()).toBe(false);
	});

	it('stays as it is while the browser’s own bar comes and goes as the page scrolls', () => {
		// An iPhone SE on its side at 150%: 250 px, whether Safari's bar covers 50 of them or not.
		layout.page = 250;
		topBar();
		tabBar();
		const bars = follow();
		for (const height of [50, 0, 50, 0]) {
			layout.browserBar = height;
			resize(250);
		}
		expect(bars.told).toEqual([false]);
	});

	it('follows the top bar as a long title in large text makes it taller', () => {
		layout.page = 210;
		const top = topBar();
		tabBar();
		const bars = follow();
		expect(bars.unpinned()).toBe(false);
		top.grow(90);
		expect(bars.unpinned()).toBe(true);
	});

	it('counts a strip stuck under the top bar, from when it comes to when it goes', () => {
		layout.page = 230;
		topBar();
		tabBar();
		const bars = follow();
		const detach = stickyStrip(sized('div', 52).element);
		expect(bars.unpinned()).toBe(true);
		detach?.();
		expect(bars.unpinned()).toBe(false);
	});

	it('unpins them where a sheet over the page asks for a higher one, until it is gone', () => {
		layout.page = 260;
		topBar();
		tabBar();
		const bars = follow();
		askWindow(260);
		expect(bars.unpinned()).toBe(false);
		askWindow(261);
		expect(bars.unpinned()).toBe(true);
		resize(261 + REPIN_MARGIN - 1);
		expect(bars.unpinned()).toBe(true);
		askWindow(0);
		expect(bars.unpinned()).toBe(false);
		bars.stop();
	});

	it('looks again when told that a bar came', () => {
		layout.page = 150;
		topBar();
		const bars = follow();
		expect(bars.unpinned()).toBe(false);
		tabBar();
		bars.check();
		expect(bars.unpinned()).toBe(true);
	});

	it('leaves the bars as they were while a field is filled in, until the keyboard is gone', () => {
		// Firefox on Android shrinks the page: 640 px, 250 with the keyboard, 130 on its side.
		layout.page = 640;
		topBar();
		tabBar();
		const bars = follow();
		write();
		resize(130);
		leaveField();
		resize(130);
		expect(bars.told).toEqual([false]);
		resize(640);
		vi.advanceTimersByTime(KEYBOARD_LEAVES_MS);
		expect(bars.told).toEqual([false]);
	});

	it('looks at a page zoomed or turned while a field is in use: a keyboard never changes its width', () => {
		layout.page = 375;
		topBar();
		tabBar();
		const bars = follow();
		write();
		layout.width = 120;
		resize(125);
		expect(bars.unpinned()).toBe(true);
	});

	it('is not held by a control that brings up no keyboard', () => {
		layout.page = 640;
		topBar();
		tabBar();
		const bars = follow();
		write('radio');
		resize(130);
		expect(bars.unpinned()).toBe(true);
	});

	it('looks once the field is left, whatever the window did meanwhile', () => {
		layout.page = 640;
		topBar();
		tabBar();
		const bars = follow();
		write();
		resize(130);
		leaveField();
		vi.advanceTimersByTime(KEYBOARD_LEAVES_MS);
		expect(bars.told).toEqual([false, true]);
	});

	it('goes by the window as it opens, even with a field already in use', () => {
		layout.page = 125;
		topBar();
		tabBar();
		write();
		expect(follow().told).toEqual([true]);
	});
});
