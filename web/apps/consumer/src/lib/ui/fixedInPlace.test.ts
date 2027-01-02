import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { keepFixedInPlace } from './fixedInPlace.ts';

/** As measured in Firefox 162 on an opened foldable: 639 px laid out, 460 of them on the screen. */
const WIDE = 639;
const TALL = 654;
let dom: Document;
let page: { content: number; scrolled: number; visible: number };
let asked: number[];
let frames: (() => void)[];
let scrolled: (() => void) | undefined;
let stop: () => void;

const height = () =>
	Math.max(page.content, TALL, parseFloat(dom.documentElement.style.minBlockSize) || 0);
/** The browser takes the page somewhere, and says so. */
const goes = (to: number) => {
	page.scrolled = to;
	scrolled?.();
};
const drawn = (times: number) => {
	for (let i = 0; i < times; i++) for (const run of frames.splice(0)) run();
};

beforeEach(() => {
	page = { content: TALL + 40, scrolled: 0, visible: 460 };
	asked = [];
	frames = [];
	dom = parseHTML('<html data-firefox-android><body></body></html>').document;
	Object.defineProperties(dom.documentElement, {
		scrollHeight: { get: height },
		clientWidth: { value: WIDE }
	});
	vi.stubGlobal('document', dom);
	vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run));
	vi.stubGlobal('cancelAnimationFrame', () => frames.splice(0));
	vi.stubGlobal('window', {
		innerHeight: TALL,
		get scrollY() {
			return page.scrolled;
		},
		get visualViewport() {
			return { width: page.visible };
		},
		scrollTo: ({ top }: { top: number }) => {
			asked.push(top);
			goes(Math.min(top, height() - TALL));
		},
		addEventListener: (_type: string, run: () => void) => (scrolled = run),
		removeEventListener: () => (scrolled = undefined)
	});
	stop = keepFixedInPlace();
});
afterEach(() => {
	stop();
	vi.unstubAllGlobals();
});

it('scrolls there and back where a page shown in part fits again', () => {
	goes(40);
	page.content = TALL;
	goes(0);
	expect(page.scrolled).toBe(2);
	drawn(2);
	expect(page.scrolled).toBe(0);
	drawn(1);
	expect(dom.documentElement.style.minBlockSize).toBeFalsy();
	expect(asked).toEqual([2, 0]);
	goes(0);
	expect(asked).toHaveLength(2);
});

it('leaves a page alone that shows its whole width', () => {
	page.visible = WIDE;
	goes(40);
	page.content = TALL;
	goes(0);
	expect(asked).toEqual([]);
});

it('leaves a page alone that a finger scrolled to its start', () => {
	goes(40);
	goes(0);
	expect(asked).toEqual([]);
});

it('does nothing in another browser', () => {
	stop();
	dom.documentElement.removeAttribute('data-firefox-android');
	stop = keepFixedInPlace();
	expect(scrolled).toBeUndefined();
	expect(asked).toEqual([]);
});

it('leaves no room behind when it is stopped in between', () => {
	goes(40);
	page.content = TALL;
	goes(0);
	stop();
	expect(dom.documentElement.style.minBlockSize).toBeFalsy();
	expect(frames).toEqual([]);
});
