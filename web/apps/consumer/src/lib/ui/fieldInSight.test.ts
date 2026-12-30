import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepFieldInSight, SETTLED_MS, WATCHED_MS } from './fieldInSight.ts';

/* The visual viewport is looked at when the test says so. */
let looks: Set<() => void>;
vi.mock('./viewport.ts', () => ({
	onViewportChange: (listener: () => void) => {
		looks.add(listener);
		return () => looks.delete(listener);
	}
}));

let win: Window & typeof globalThis;
let viewport: { width: number; height: number; scale: number };
let focused: Element | null;
/** Where the scroller shows on the screen, and the field in its content (the scroller 60 px from the top). */
let bottom: number;
let field: { top: number; height: number };
let scrollTop: number;
let stop: () => void;
const TOP = 60;
const get = (id: string) => win.document.getElementById(id) as unknown as HTMLElement;
const box = (top: number, end: number) => ({ top, bottom: end }) as DOMRect;
/** What shows of the field, in the scroller's own coordinates. */
const shown = () => [field.top - scrollTop, field.top + field.height - scrollTop];

beforeEach(() => {
	vi.useFakeTimers();
	looks = new Set();
	win = parseHTML(
		`<html><body><dialog id="sheet"><div id="body"><input id="field"><button id="other"></button></div></dialog><input id="page"></body></html>`
	) as unknown as Window & typeof globalThis;
	viewport = { width: 428, height: 468, scale: 1 };
	bottom = 468;
	field = { top: 200, height: 44 };
	scrollTop = 0;
	focused = get('field');
	Object.defineProperty(win.document, 'activeElement', { configurable: true, get: () => focused });
	vi.stubGlobal('document', win.document);
	vi.stubGlobal('HTMLElement', win.HTMLElement);
	vi.stubGlobal('window', { visualViewport: viewport });
	get('body').getBoundingClientRect = () => box(TOP, bottom);
	get('field').getBoundingClientRect = () => box(TOP + shown()[0], TOP + shown()[1]);
	Object.defineProperty(get('body'), 'scrollTop', {
		configurable: true,
		get: () => scrollTop,
		set: (to: number) => {
			scrollTop = to;
			fire('scroll');
		}
	});
	stop = keepFieldInSight(get('sheet'), () => get('body'));
});
afterEach(() => {
	stop();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

/* On the dialog itself: the browser hands it the scroll of the body as it captures, linkedom does not. */
const fire = (type: string) => get('sheet').dispatchEvent(new win.Event(type));
const look = () => looks.forEach((listener) => listener());
/** The visible part takes another size, and the scroller with it. */
function resize(width: number, height: number) {
	Object.assign(viewport, { width, height });
	bottom = height;
	look();
}
const settle = () => vi.advanceTimersByTime(SETTLED_MS);

describe('keepFieldInSight', () => {
	it('shows the field whole after a turn left it partly under the edge (iOS 15.5)', () => {
		// 60 to 203 px for the body, the field at 260 to 304.
		resize(926, 203);
		settle();
		expect(shown()).toEqual([143 - 44 - 4, 143 - 4]);
	});

	it('scrolls back up to a field cut at the top', () => {
		scrollTop = 220;
		resize(926, 203);
		settle();
		expect(shown()).toEqual([4, 48]);
	});

	it('leaves a field alone that shows whole, and one in no use', () => {
		resize(428, 400);
		settle();
		expect(scrollTop).toBe(0);
		for (const other of [get('page'), get('other'), null]) {
			focused = other;
			resize(926, 203);
			settle();
			resize(428, 468);
			settle();
			expect(scrollTop).toBe(0);
		}
	});

	it('waits for the last step of a turn', () => {
		resize(926, 100);
		vi.advanceTimersByTime(SETTLED_MS - 1);
		resize(926, 203);
		vi.advanceTimersByTime(SETTLED_MS - 1);
		expect(scrollTop).toBe(0);
		settle();
		expect(shown()[1]).toBe(139);
	});

	it('looks once for each change, not again as the view only moves', () => {
		resize(926, 203);
		settle();
		scrollTop = 0;
		look();
		settle();
		expect(scrollTop).toBe(0);
	});

	it("leaves the person's own scroll alone while they are at it", () => {
		for (const type of ['touchmove', 'wheel']) {
			resize(926, 203);
			fire(type);
			settle();
			expect(scrollTop).toBe(0);
			resize(428, 468);
			settle();
		}
	});

	it('does not fetch back a field they scrolled away, until a field takes the focus', () => {
		fire('touchmove');
		get('body').scrollTop = 300;
		resize(926, 203);
		settle();
		expect(scrollTop).toBe(300);
		fire('focusin');
		resize(428, 468);
		settle();
		expect(shown()[0]).toBe(4);
	});

	it('does not take the scroll the browser cuts down during a turn for theirs', () => {
		scrollTop = 150;
		bottom = 203;
		// The body is laid out anew and its scroll cut, the field out of sight, all at the old size still.
		get('body').scrollTop = 20;
		resize(926, 203);
		settle();
		expect(shown()[1]).toBe(139);
		// The same after a scroll of the person's before the last turn.
		fire('wheel');
		get('body').scrollTop = 90;
		resize(428, 468);
		settle();
		bottom = 203;
		get('body').scrollTop = 20;
		resize(926, 203);
		settle();
		expect(shown()[1]).toBe(139);
	});

	it('does not take that scroll for theirs a while after they nudged the sheet', () => {
		fire('touchmove');
		get('body').scrollTop = 10;
		vi.advanceTimersByTime(1000);
		bottom = 203;
		get('body').scrollTop = 0;
		resize(926, 203);
		settle();
		expect(shown()[1]).toBe(139);
	});

	it('knows a fling as theirs while it runs on', () => {
		fire('touchmove');
		for (let moved = 30; moved <= 300; moved += 30) {
			vi.advanceTimersByTime(100);
			get('body').scrollTop = moved;
		}
		vi.advanceTimersByTime(1000);
		resize(926, 203);
		settle();
		expect(scrollTop).toBe(300);
	});

	it('takes a pinch zoom for no change of size', () => {
		Object.assign(viewport, { width: 214, height: 234, scale: 2 });
		bottom = 203;
		look();
		settle();
		expect(scrollTop).toBe(0);
	});

	it('shows a field too tall to fit from the edge it is nearest to, and leaves one that fills it', () => {
		field = { top: 100, height: 300 };
		resize(926, 203);
		settle();
		expect(shown()[0]).toBe(0);
		scrollTop = 150;
		resize(926, 180);
		settle();
		expect(scrollTop).toBe(150);
	});

	it('waits for a sheet that takes its new height after the turn (iOS 15.5)', () => {
		// The rented Mac: 203 px in sight at once, the sheet's end at 269, 216 and 199 px in 0.3 s.
		get('sheet').getBoundingClientRect = () => box(4, bottom);
		field = { top: 102, height: 44 };
		resize(926, 203);
		for (const end of [269, 216]) {
			bottom = end;
			vi.advanceTimersByTime(SETTLED_MS);
		}
		expect(scrollTop).toBe(0);
		bottom = 199;
		vi.advanceTimersByTime(2 * SETTLED_MS);
		expect(TOP + shown()[1]).toBe(195);
	});

	it('shows it again after a sheet that paused before its last step', () => {
		get('sheet').getBoundingClientRect = () => box(4, bottom);
		field = { top: 102, height: 44 };
		viewport.width = 926;
		viewport.height = 203;
		bottom = 216;
		look();
		vi.advanceTimersByTime(260);
		bottom = 199;
		vi.advanceTimersByTime(WATCHED_MS);
		expect(TOP + shown()[1]).toBe(195);
	});

	it('leaves it to a finger put down after that pause', () => {
		get('sheet').getBoundingClientRect = () => box(4, bottom);
		field = { top: 102, height: 44 };
		resize(926, 216);
		vi.advanceTimersByTime(260);
		fire('touchmove');
		bottom = 199;
		vi.advanceTimersByTime(3 * WATCHED_MS);
		expect(scrollTop).toBe(0);
	});

	it('does not undo a scroll with the keys while it still watches the sheet', () => {
		get('sheet').getBoundingClientRect = () => box(4, bottom);
		field = { top: 102, height: 44 };
		resize(926, 199);
		vi.advanceTimersByTime(260);
		expect(TOP + shown()[1]).toBe(195);
		get('body').scrollTop = 0;
		vi.advanceTimersByTime(3 * WATCHED_MS);
		expect(scrollTop).toBe(0);
	});

	it('leaves the field to a finger put down while the sheet still settles', () => {
		get('sheet').getBoundingClientRect = () => box(4, bottom);
		resize(926, 203);
		bottom = 216;
		vi.advanceTimersByTime(SETTLED_MS);
		fire('touchmove');
		vi.advanceTimersByTime(10 * SETTLED_MS);
		expect(scrollTop).toBe(0);
	});

	it('stops with the dialog', () => {
		resize(926, 203);
		stop();
		settle();
		expect(scrollTop).toBe(0);
		expect(looks.size).toBe(0);
	});
});
