import { beforeEach, describe, expect, it, vi } from 'vitest';
import { leavesTooLittle, pinIfRoom, STICKY_ROOM } from './pinIfRoom.ts';

// The parser's library loads here: on a busy PC that took longer than a hook may (11.6 s).
new DOMParser().parseFromString('<body></body>', 'text/html');

// The ResizeObserver the attachment makes, run by hand for what it observes (Node lays nothing out),
// the viewport's own news (on iPhone the keyboard comes only that way, not as a window resize), and
// a page of the test's own with the shell's bars where the test puts them.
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
/** The page's marks as they change, told by hand. */
const marked = new Set<() => void>();
vi.stubGlobal(
	'MutationObserver',
	class {
		run: () => void;
		constructor(run: () => void) {
			this.run = run;
		}
		observe() {
			marked.add(this.run);
		}
		disconnect() {
			marked.delete(this.run);
		}
	}
);
const viewportNews = vi.hoisted(() => new Set<() => void>());
vi.mock('./viewport.ts', async (original) => ({
	...(await original<typeof import('./viewport.ts')>()),
	onViewportChange: (listener: () => void) => {
		viewportNews.add(listener);
		return () => viewportNews.delete(listener);
	}
}));

vi.mock('./platform.ts', () => ({
	isTypingTarget: (target: { typing?: boolean } | null) => target?.typing === true
}));

const viewport = { width: 0, height: 0, offsetTop: 0, pageTop: 0, scale: 1 };
const page = { scrollY: 0 };
const resizes = new Set<() => void>();
vi.stubGlobal('window', {
	get visualViewport() {
		return viewport;
	},
	get innerHeight() {
		return viewport.height;
	},
	get scrollY() {
		return page.scrollY;
	},
	addEventListener: (_: string, run: () => void) => resizes.add(run),
	removeEventListener: (_: string, run: () => void) => resizes.delete(run)
});
// In a page Safari zooms, a field in use brings the keyboard: none is, here.
vi.stubGlobal('HTMLElement', class {});
/** The window resized (a turn), as the browser tells it. */
const resizeWindow = (height: number) => {
	viewport.height = height;
	resizes.forEach((run) => run());
};
/** The visible area changed with no window resize (the iPhone's keyboard), as viewport.ts tells it. */
const viewportChanged = (change: Partial<typeof viewport>) => {
	Object.assign(viewport, change);
	viewportNews.forEach((run) => run());
};

/** How wide the page is laid out. */
const laidOut = (width: number) =>
	Object.defineProperty(document.documentElement, 'clientWidth', {
		configurable: true,
		get: () => width
	});

/** An element of the page whose box the test gives, and can move. */
function boxed(tag: string, attribute: string | null, box: { top: number; height: number }) {
	const element = document.createElement(tag);
	if (attribute) element.setAttribute(attribute, '');
	element.getBoundingClientRect = () =>
		({ top: box.top, bottom: box.top + box.height, height: box.height }) as DOMRect;
	document.body.append(element);
	return box;
}

/** The bar, `height` px tall, which the test can grow. */
function bar(height: number) {
	const element = document.createElement('div');
	let now = height;
	Object.defineProperty(element, 'offsetHeight', { configurable: true, get: () => now });
	document.body.append(element);
	return {
		element,
		unpinned: () => element.hasAttribute('data-unpinned'),
		grow: (to: number) => {
			now = to;
			observed.get(element)?.();
		}
	};
}

beforeEach(() => {
	vi.stubGlobal('document', new DOMParser().parseFromString('<body></body>', 'text/html'));
	observed.clear();
	viewportNews.clear();
	marked.clear();
	resizes.clear();
	Object.assign(viewport, { width: 0, height: 0, offsetTop: 0, pageTop: 0, scale: 1 });
	page.scrollY = 0;
});

/** Firefox's copy of the bar, where its contents may be (underThumb.ts). */
let copy: Element | undefined;
vi.mock('./underThumb.ts', () => ({
	underThumb: () => undefined,
	inBar: (bar: Element, node: Node | null) => bar.contains(node) || !!copy?.contains(node)
}));

describe('pinIfRoom', () => {
	it('keeps the library dock’s rule: 160 px of the page left in sight, or not pinned', () => {
		expect(STICKY_ROOM).toBe(160);
		expect(leavesTooLittle(548, 134, 110)).toBe(false);
		expect(leavesTooLittle(306, 54, 165)).toBe(true);
	});

	it('stands the bar at the page’s end on an iPhone SE on its side at a large text size', () => {
		// iOS 17.5 on the rented Mac: 306 px visible, the top bar 54, the bar's buttons wrapped to 165.
		viewport.height = 306;
		boxed('header', 'data-shell-topbar', { top: 0, height: 54 });
		const assignment = bar(165);
		pinIfRoom(16)(assignment.element);
		expect(assignment.unpinned()).toBe(true);
	});

	it('counts the gap kept under the bar with it', () => {
		// 56 + 80 + 160 = 296: pinned with no gap, not with the assignment's 16 px.
		viewport.height = 296;
		boxed('header', 'data-shell-topbar', { top: 0, height: 56 });
		const plain = bar(80);
		pinIfRoom()(plain.element);
		expect(plain.unpinned()).toBe(false);
		const assignment = bar(80);
		pinIfRoom(16)(assignment.element);
		expect(assignment.unpinned()).toBe(true);
	});

	describe('where answers are written above it', () => {
		/** The field or button in use, and the news of it. */
		const focus = (element: object | null, from: Element | Document = document) => {
			Object.defineProperty(document, 'activeElement', { configurable: true, value: element });
			const news = document.createEvent('Event');
			news.initEvent('focusin', true, false);
			from.dispatchEvent(news);
		};
		const field = { typing: true };

		it('counts the bar twice while one is, as Safari centres the field', () => {
			// 375 px over the keyboard of an iPhone 390 px wide: the row is 65 px, 117 with a failed save.
			viewport.height = 375;
			const once = bar(117);
			pinIfRoom()(once.element);
			const quiz = bar(117);
			pinIfRoom(0, true)(quiz.element);
			expect([once, quiz].map((one) => one.unpinned())).toEqual([false, false]);
			focus(field);
			expect([once, quiz].map((one) => one.unpinned())).toEqual([false, true]);
			quiz.grow(65);
			expect(quiz.unpinned()).toBe(false);
		});

		it('counts it once where none is, as on a phone on its side: "Avanti" stays', () => {
			viewport.height = 280;
			const quiz = bar(65);
			pinIfRoom(0, true)(quiz.element);
			expect(quiz.unpinned()).toBe(false);
			focus({ typing: false });
			expect(quiz.unpinned()).toBe(false);
			focus(field);
			expect(quiz.unpinned()).toBe(true);
			focus(null);
			expect(quiz.unpinned()).toBe(false);
		});

		it('stays where it is as its own button is pressed', () => {
			viewport.height = 375;
			const quiz = bar(117);
			const retry = document.createElement('button');
			quiz.element.append(retry);
			focus(field);
			pinIfRoom(0, true)(quiz.element);
			expect(quiz.unpinned()).toBe(true);
			focus(retry, retry);
			expect(quiz.unpinned()).toBe(true);
			// The viewport's own news comes a frame after the press.
			viewportChanged({});
			expect(quiz.unpinned()).toBe(true);
			focus(null);
			expect(quiz.unpinned()).toBe(false);
		});

		it('stays there too while its contents are in Firefox’s copy of it', () => {
			viewport.height = 375;
			const quiz = bar(117);
			copy = document.createElement('div');
			const retry = document.createElement('button');
			copy.append(retry);
			focus(field);
			pinIfRoom(0, true)(quiz.element);
			expect(quiz.unpinned()).toBe(true);
			focus(retry, retry);
			viewportChanged({});
			expect(quiz.unpinned()).toBe(true);
			copy = undefined;
		});

		it('changes once as the keyboard comes, and once as it goes', () => {
			// An iPhone SE at 200%: 553 px in sight, 300 over the keyboard, the quiz's row 97 px.
			viewport.height = 553;
			focus(field);
			const quiz = bar(97);
			pinIfRoom(0, true)(quiz.element);
			const states: boolean[] = [];
			for (const height of [553, 480, 400, 354, 353, 300, 310, 300, 353, 360, 377, 378, 480, 553]) {
				viewportChanged({ height });
				states.push(quiz.unpinned());
			}
			expect(states.map(Number).join('')).toBe('00001111111000');
		});
	});

	it('counts what the tab bar covers', () => {
		// 360 - 56 - 80 leaves 224; less the tab bar's 68, 156.
		viewport.height = 360;
		boxed('header', 'data-shell-topbar', { top: 0, height: 56 });
		const before = bar(80);
		pinIfRoom()(before.element);
		expect(before.unpinned()).toBe(false);
		boxed('nav', 'data-shell-tabbar', { top: 292, height: 68 });
		const after = bar(80);
		pinIfRoom()(after.element);
		expect(after.unpinned()).toBe(true);
	});

	it('tells what stands around the bar, which keeps room for it only while it is pinned', () => {
		viewport.height = 300;
		boxed('header', 'data-shell-topbar', { top: 0, height: 56 });
		const form = document.createElement('div');
		document.body.append(form);
		const assignment = bar(110);
		form.append(assignment.element);
		const detach = pinIfRoom()(assignment.element);
		expect(form.hasAttribute('data-bar-unpinned')).toBe(true);
		viewportChanged({ height: 548 });
		expect(form.hasAttribute('data-bar-unpinned')).toBe(false);
		viewportChanged({ height: 300 });
		assignment.element.remove();
		if (typeof detach === 'function') detach();
		// The next bar here starts pinned.
		expect(form.hasAttribute('data-bar-unpinned')).toBe(false);
	});

	it('unpins it as the iPhone’s keyboard takes the room, told only by viewport.ts, and pins it again', () => {
		viewport.height = 548;
		boxed('header', 'data-shell-topbar', { top: 0, height: 56 });
		const assignment = bar(110);
		const detach = pinIfRoom()(assignment.element);
		expect(assignment.unpinned()).toBe(false);
		viewportChanged({ height: 300 });
		expect(assignment.unpinned()).toBe(true);
		viewportChanged({ height: 548 });
		expect(assignment.unpinned()).toBe(false);
		if (typeof detach === 'function') detach();
		expect(viewportNews.size + resizes.size + marked.size).toBe(0);
	});

	it('follows the window as it resizes (a turn)', () => {
		viewport.height = 548;
		boxed('header', 'data-shell-topbar', { top: 0, height: 56 });
		const assignment = bar(110);
		pinIfRoom()(assignment.element);
		resizeWindow(300);
		expect(assignment.unpinned()).toBe(true);
	});

	it('follows the bar’s own height: its buttons wrapping at a larger text', () => {
		viewport.height = 420;
		boxed('header', 'data-shell-topbar', { top: 0, height: 56 });
		const assignment = bar(80);
		pinIfRoom()(assignment.element);
		expect(assignment.unpinned()).toBe(false);
		assignment.grow(220);
		expect(assignment.unpinned()).toBe(true);
	});

	it('counts no bar that is not drawn (a top bar of no height, no tab bar)', () => {
		viewport.height = 380;
		boxed('header', 'data-shell-topbar', { top: 0, height: 0 });
		const assignment = bar(200);
		pinIfRoom()(assignment.element);
		expect(assignment.unpinned()).toBe(false);
	});

	it('gives the same answer with the keyboard up in Safari, whose rects count from the visible top', () => {
		// The page panned 284 px for the keyboard, 380 px visible, the top bar's 56 at the visible top.
		// By the standard its rect lies at 284, offsetTop 284 and scrollY 0; Safari gives it at 0 and
		// scrollY at 284 (visibleTop.ts).
		viewport.height = 380;
		Object.assign(viewport, { offsetTop: 284, pageTop: 284 });
		const standard = boxed('header', 'data-shell-topbar', { top: 284, height: 56 });
		const one = bar(170);
		pinIfRoom()(one.element);
		standard.top = 0;
		page.scrollY = 284;
		const two = bar(170);
		pinIfRoom()(two.element);
		// 380 - 56 - 170 leaves 154 either way: the top bar counted, from where the visible part starts.
		expect([one.unpinned(), two.unpinned()]).toEqual([true, true]);
	});

	it('counts nothing for shell bars that scroll with the page, wherever it is scrolled', () => {
		// 300 - 56 - 66 - 90 leaves 88 under bars that stay over the page; 210 once they do not.
		viewport.height = 300;
		const top = boxed('header', 'data-shell-topbar', { top: 0, height: 56 });
		const tabs = boxed('nav', 'data-shell-tabbar', { top: 234, height: 64 });
		const answer = bar(90);
		pinIfRoom()(answer.element);
		expect(answer.unpinned()).toBe(true);
		document.documentElement.setAttribute('data-bars-unpinned', '');
		const seen = [0, -30, -600].map((scrolled) => {
			top.top = scrolled;
			tabs.top = 634 + scrolled;
			resizeWindow(300);
			return answer.unpinned();
		});
		expect(seen).toEqual([false, false, false]);
	});

	it('looks again as the shell’s bars come back over the page, which no viewport event tells', () => {
		// 240 px high: 166 beside the bar alone, 46 once the shell's bars are pinned again.
		viewport.height = 240;
		document.documentElement.setAttribute('data-bars-unpinned', '');
		boxed('header', 'data-shell-topbar', { top: 0, height: 56 });
		boxed('nav', 'data-shell-tabbar', { top: 176, height: 64 });
		const wizard = bar(62);
		pinIfRoom(12)(wizard.element);
		expect(wizard.unpinned()).toBe(false);
		document.documentElement.removeAttribute('data-bars-unpinned');
		marked.forEach((run) => run());
		expect(wizard.unpinned()).toBe(true);
	});

	it('leaves the bar as it is while the page is zoomed in with two fingers and panned', () => {
		viewport.height = 548;
		boxed('header', 'data-shell-topbar', { top: 0, height: 56 });
		const assignment = bar(110);
		pinIfRoom()(assignment.element);
		expect(assignment.unpinned()).toBe(false);
		laidOut(375);
		for (const height of [228, 300, 120]) viewportChanged({ scale: 2.4, width: 156, height });
		expect(assignment.unpinned()).toBe(false);
	});

	it('stands the bar at the page’s end in a page zoomed to 300 % by Safari 18.6, whose scale is 3', () => {
		// On the rented Mac, on its side: a visible area of 222x108, as wide as the page is laid out.
		Object.assign(viewport, { width: 222, height: 108, scale: 3 });
		laidOut(222);
		const booking = bar(165);
		pinIfRoom(12)(booking.element);
		expect(booking.unpinned()).toBe(true);
	});
});

describe('pinIfRoom at the limit', () => {
	it('does not go back and forth by a pixel of the browser’s bars: pinned again only 24 px further', () => {
		// 56 px of top bar and an 80 px bar: 296 px visible leaves exactly 160.
		boxed('header', 'data-shell-topbar', { top: 0, height: 56 });
		const assignment = bar(80);
		viewport.height = 295;
		pinIfRoom()(assignment.element);
		expect(assignment.unpinned()).toBe(true);
		for (const height of [296, 297, 300, 319, 296, 318]) {
			resizeWindow(height);
			expect(assignment.unpinned()).toBe(true);
		}
		resizeWindow(320);
		expect(assignment.unpinned()).toBe(false);
		for (const height of [319, 300, 296]) {
			resizeWindow(height);
			expect(assignment.unpinned()).toBe(false);
		}
		resizeWindow(295);
		expect(assignment.unpinned()).toBe(true);
	});

	it('decides by what the state does not change: the same reading gives the same answer twice', () => {
		boxed('header', 'data-shell-topbar', { top: 0, height: 56 });
		const assignment = bar(80);
		viewport.height = 290;
		pinIfRoom()(assignment.element);
		const first = assignment.unpinned();
		assignment.grow(80);
		resizeWindow(290);
		expect(assignment.unpinned()).toBe(first);
	});
});
