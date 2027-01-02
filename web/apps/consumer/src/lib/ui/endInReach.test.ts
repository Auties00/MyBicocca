import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const zoomed = vi.hoisted(() => ({ is: false }));
vi.mock('./viewport.ts', () => ({
	KEYBOARD_OCCLUSION_THRESHOLD_PX: 140,
	pinched: () => zoomed.is
}));
const { keepEndInReach } = await import('./endInReach.ts');

/** As measured in Firefox 162 on Android 9, 420 px wide: 588 px beside its bar, 663 without it. */
const LOW = 588;
const FULL = 662.7;
let listeners: Map<string, (event?: object) => void>;
let page: { height: number; scrolled: number; window: number; whole: number };
let measured: number;
let dom: Document;
let stop: () => void;

beforeEach(() => {
	zoomed.is = false;
	page = { height: 887, scrolled: 224.8, window: LOW, whole: FULL };
	measured = 0;
	listeners = new Map();
	dom = parseHTML(
		'<html><body><main><ul><li></li></ul><i class="sheet"></i></main></body></html>'
	).document;
	const room = () => parseFloat(dom.body.style.paddingBlockEnd) || 0;
	Object.defineProperty(dom.documentElement, 'scrollHeight', { get: () => page.height + room() });
	const create = dom.createElement.bind(dom);
	dom.createElement = ((name: string) =>
		Object.assign(create(name), {
			getBoundingClientRect: () => {
				measured++;
				return { height: page.whole };
			}
		})) as typeof dom.createElement;
	vi.stubGlobal('document', dom);
	// The list scrolls by itself, in a sheet a finger moves.
	Object.assign(dom.querySelector('ul')!, { scrollHeight: 400, clientHeight: 200 });
	vi.stubGlobal('getComputedStyle', (at: Element) => ({
		overflowY: at.tagName === 'UL' ? 'auto' : 'visible',
		touchAction: at.className === 'sheet' ? 'none' : 'auto'
	}));
	vi.stubGlobal('window', {
		get innerHeight() {
			return page.window;
		},
		get scrollY() {
			return page.scrolled;
		},
		addEventListener: (type: string, run: () => void) => listeners.set(type, run),
		removeEventListener: (type: string) => listeners.delete(type)
	});
	stop = keepEndInReach();
});
afterEach(() => {
	stop();
	vi.unstubAllGlobals();
});

const draw = (by: number, fingers = 1, on = 'main') => {
	listeners.get('touchstart')!({
		target: dom.querySelector(on),
		touches: Array(fingers).fill({ clientY: 400 })
	});
	listeners.get('touchend')!({ changedTouches: [{ clientY: 400 - by }] });
};
const room = () => dom.body.style.paddingBlockEnd ?? '';

it('gives a page more room where its end stays out of reach and the browser’s bar stays', () => {
	draw(300);
	expect(room()).toBe('');
	draw(300);
	expect(parseFloat(room())).toBeCloseTo(FULL - LOW);
	// At the new end nothing is missing: no more of it.
	page.scrolled = 299.5;
	draw(300);
	draw(300);
	expect(parseFloat(room())).toBeCloseTo(FULL - LOW);
	// The bar folds after all.
	page.window = 663;
	listeners.get('resize')!();
	expect(room()).toBe('');
});

it('does so on a page that is longer than the window, yet shorter than without the bar', () => {
	Object.assign(page, { height: 616, scrolled: 0, window: LOW });
	draw(100);
	draw(100);
	expect(parseFloat(room())).toBeCloseTo(FULL - LOW);
});

it('sees a page at its furthest once the scrolling has ended, if not as the finger leaves it', () => {
	const late = (told: number, rests: number) => {
		page.scrolled = told;
		draw(300);
		page.scrolled = rests;
		listeners.get('scrollend')!();
	};
	late(214, 224.8);
	expect(room()).toBe('');
	// One finger counts once, however often the scrolling ends.
	listeners.get('scrollend')!();
	expect(room()).toBe('');
	late(201, 224.8);
	expect(parseFloat(room())).toBeCloseTo(FULL - LOW);
});

it('wants the two fingers one after the other at the furthest', () => {
	draw(300);
	page.scrolled = 120;
	draw(300);
	listeners.get('scrollend')!();
	page.scrolled = 224.8;
	draw(300);
	expect(room()).toBe('');
	// The scrolling a script or a wheel does is no finger's.
	listeners.get('scrollend')!();
	expect(room()).toBe('');
	draw(300);
	expect(parseFloat(room())).toBeCloseTo(FULL - LOW);
});

it('leaves every other page as it is', () => {
	const twice = (by = 300, fingers = 1) => {
		draw(by, fingers);
		draw(by, fingers);
		return room();
	};
	// The bar folded, as the first finger does elsewhere.
	Object.assign(page, { height: 887, scrolled: 224, window: 663 });
	expect(twice()).toBe('');
	// The end in reach beside the bar: kept by the browser's own setting, or Safari.
	Object.assign(page, { height: 887, scrolled: 299, window: LOW });
	expect(twice()).toBe('');
	// On the way there.
	Object.assign(page, { height: 887, scrolled: 120, window: LOW });
	expect(twice()).toBe('');
	// A page that fits.
	Object.assign(page, { height: LOW, scrolled: 0, window: LOW });
	expect(twice()).toBe('');
	// A keyboard, a tap, a finger down, two fingers, a page zoomed in.
	Object.assign(page, { height: 887, scrolled: 224.8, window: 300 });
	expect(twice()).toBe('');
	page.window = LOW;
	expect([twice(5), twice(-300), twice(300, 2)]).toEqual(['', '', '']);
	zoomed.is = true;
	expect(twice()).toBe('');
});

it('wants both tries at one window: the first may have folded the bar', () => {
	draw(300);
	listeners.get('resize')!();
	draw(300);
	expect(room()).toBe('');
});

it('leaves out a finger that draws something else than the page', () => {
	// Longer than the window and shorter than without the bar: it stands at its furthest all along.
	Object.assign(page, { height: 616, scrolled: 0 });
	for (const on of ['li', '.sheet']) {
		draw(300, 1, on);
		draw(300, 1, on);
		expect(room()).toBe('');
	}
	dom.documentElement.setAttribute('data-modal-open', '');
	draw(300);
	draw(300);
	expect(room()).toBe('');
	dom.documentElement.removeAttribute('data-modal-open');
	// A list that fits lets the page have the finger.
	Object.assign(dom.querySelector('ul')!, { scrollHeight: 200 });
	draw(300, 1, 'li');
	draw(300, 1, 'li');
	expect(parseFloat(room())).toBeCloseTo(FULL - LOW);
});

it('keeps the room under a keyboard, and as high as the bar after a turn', () => {
	draw(300);
	draw(300);
	const resize = (window: number, whole = page.whole) => {
		Object.assign(page, { window, whole });
		listeners.get('resize')!();
		return parseFloat(room());
	};
	expect(resize(300)).toBeCloseTo(FULL - LOW);
	expect(resize(LOW)).toBeCloseTo(FULL - LOW);
	expect(resize(300, 356)).toBeCloseTo(56);
	expect(resize(356)).toBeNaN();
});

it('measures near a page’s end alone, once for a window', () => {
	page.scrolled = 40;
	draw(300);
	expect(measured).toBe(0);
	page.scrolled = 224.8;
	draw(300);
	draw(300);
	expect(measured).toBe(1);
});

it('gives no room in a browser that does not know lvh', () => {
	page.whole = 0;
	draw(300);
	draw(300);
	expect(room()).toBe('');
});
