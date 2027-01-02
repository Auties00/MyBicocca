import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hasControl, scrollStop, scrolls, whetherScrolls } from './scrollStop.ts';

let page: Document;
let win: Window & typeof globalThis;
let focused: Element | null;
/* What the page lays out, standing in for the browser's layout: how tall the area's content is. */
let contentHeight: number;
let overflowY: string;
const get = (id: string) => page.getElementById(id) as unknown as HTMLElement;
/* What the page's MutationObserver was asked to follow, and the function it calls: the browser's own
   observer reports a change of an attribute; linkedom's does not, so the tests call it. */
let observed: { callback: () => void; options: MutationObserverInit }[] = [];

beforeEach(() => {
	win = parseHTML(
		`<html><body><div id="area"><p>Lorem ipsum</p></div><h2 id="title">Title</h2></body></html>`
	) as unknown as Window & typeof globalThis;
	page = win.document;
	contentHeight = 500;
	overflowY = 'auto';
	vi.stubGlobal('document', page);
	vi.stubGlobal('window', win);
	vi.stubGlobal('getComputedStyle', () => ({ overflowX: 'visible', overflowY }));
	vi.stubGlobal('requestAnimationFrame', (run: () => void) => (run(), 0));
	vi.stubGlobal('cancelAnimationFrame', () => {});
	vi.stubGlobal('ResizeObserver', undefined);
	/* Content changes are followed by the browser's observer; the tests send a resize instead. */
	observed = [];
	vi.stubGlobal(
		'MutationObserver',
		class {
			constructor(callback: () => void) {
				observed.push({ callback, options: {} });
			}
			observe(_target: unknown, options: MutationObserverInit) {
				observed[observed.length - 1].options = options;
			}
			disconnect() {}
		}
	);
	const proto = win.HTMLElement.prototype as unknown as Record<string, unknown>;
	const define = (name: string, get: (this: Element) => unknown) =>
		Object.defineProperty(proto, name, { configurable: true, get });
	define('scrollHeight', function () {
		return this.id === 'area' ? contentHeight : 0;
	});
	define('clientHeight', function () {
		return this.id === 'area' ? 200 : 0;
	});
	define('scrollWidth', () => 0);
	define('clientWidth', () => 0);
	define('tabIndex', function () {
		const value = this.getAttribute('tabindex');
		if (value !== null) return Number(value);
		return /^(BUTTON|A|INPUT)$/.test(this.tagName) ? 0 : -1;
	});
	Object.defineProperty(proto, 'getClientRects', { configurable: true, value: () => [{}] });
	focused = page.body;
	Object.defineProperty(page, 'activeElement', { configurable: true, get: () => focused });
});
afterEach(() => vi.unstubAllGlobals());

const attach = () => scrollStop(() => 'title')(get('area')) as () => void;

describe('scrolls and hasControl', () => {
	it('tells an area that scrolls from one that fits or only overflows', () => {
		expect(scrolls(get('area'))).toBe(true);
		contentHeight = 200;
		expect(scrolls(get('area'))).toBe(false);
		contentHeight = 500;
		overflowY = 'visible';
		expect(scrolls(get('area'))).toBe(false);
	});

	it('finds a control Tab reaches inside, and not one disabled or out of the order', () => {
		expect(hasControl(get('area'))).toBe(false);
		get('area').insertAdjacentHTML('beforeend', '<button id="b" disabled>b</button>');
		expect(hasControl(get('area'))).toBe(false);
		get('area').insertAdjacentHTML('beforeend', '<span tabindex="-1">s</span>');
		expect(hasControl(get('area'))).toBe(false);
		get('area').insertAdjacentHTML('beforeend', '<a href="#x">x</a>');
		expect(hasControl(get('area'))).toBe(true);
	});
});

describe('scrollStop', () => {
	it('gives an area that scrolls with only text a named Tab stop, and takes it away with it', () => {
		const release = attach();
		const area = get('area');
		expect(area.getAttribute('tabindex')).toBe('0');
		expect(area.getAttribute('role')).toBe('region');
		expect(area.getAttribute('aria-labelledby')).toBe('title');
		release();
		expect(area.hasAttribute('tabindex')).toBe(false);
		expect(area.hasAttribute('role')).toBe(false);
		expect(area.hasAttribute('aria-labelledby')).toBe(false);
	});

	it('gives none where nothing scrolls, or a control inside lets the keys scroll it', () => {
		contentHeight = 200;
		attach();
		expect(get('area').hasAttribute('tabindex')).toBe(false);
		contentHeight = 500;
		get('area').insertAdjacentHTML('beforeend', '<button>ok</button>');
		win.dispatchEvent(new win.Event('resize'));
		expect(get('area').hasAttribute('tabindex')).toBe(false);
	});

	it('follows the area: the stop comes as it starts to scroll and goes once it fits', () => {
		contentHeight = 200;
		attach();
		contentHeight = 500;
		win.dispatchEvent(new win.Event('resize'));
		expect(get('area').getAttribute('tabindex')).toBe('0');
		contentHeight = 200;
		win.dispatchEvent(new win.Event('resize'));
		expect(get('area').hasAttribute('tabindex')).toBe(false);
	});

	it('tells once that the area scrolls and once that it no longer does, with a control inside too', () => {
		const heard: boolean[] = [];
		get('area').insertAdjacentHTML('beforeend', '<button>ok</button>');
		scrollStop(
			() => 'title',
			(now) => heard.push(now)
		)(get('area'));
		win.dispatchEvent(new win.Event('resize'));
		expect(heard).toEqual([true]);
		contentHeight = 200;
		win.dispatchEvent(new win.Event('resize'));
		expect(heard).toEqual([true, false]);
	});

	it('tells alone whether an area scrolls, at once and as it changes, and leaves its own order', () => {
		const heard: boolean[] = [];
		contentHeight = 200;
		get('area').setAttribute('tabindex', '-1');
		const leave = whetherScrolls((now) => heard.push(now))(get('area')) as () => void;
		expect(heard).toEqual([false]);
		contentHeight = 500;
		observed[0]!.callback();
		win.dispatchEvent(new win.Event('resize'));
		expect(heard).toEqual([false, true]);
		expect(get('area').getAttribute('tabindex')).toBe('-1');
		leave();
		contentHeight = 200;
		win.dispatchEvent(new win.Event('resize'));
		expect(heard).toEqual([false, true]);
	});

	it('follows a control that only changes state, with no change of size', () => {
		get('area').insertAdjacentHTML('beforeend', '<button id="b" disabled>ok</button>');
		attach();
		expect(get('area').getAttribute('tabindex')).toBe('0');
		const { callback, options } = observed[0];
		expect(options.attributes).toBe(true);
		expect(options.attributeFilter).toEqual(
			expect.arrayContaining(['disabled', 'inert', 'hidden'])
		);
		/* The button enabled: the arrow keys scroll the area from it, the stop goes. */
		get('b').removeAttribute('disabled');
		callback();
		expect(get('area').hasAttribute('tabindex')).toBe(false);
		/* Disabled again: the area has only text once more, the stop comes back. */
		get('b').setAttribute('disabled', '');
		callback();
		expect(get('area').getAttribute('tabindex')).toBe('0');
	});

	it('keeps the stop while it has the focus, and lets it go once the focus leaves', () => {
		attach();
		focused = get('area');
		contentHeight = 200;
		win.dispatchEvent(new win.Event('resize'));
		expect(get('area').getAttribute('tabindex')).toBe('0');
		focused = page.body;
		get('area').dispatchEvent(new win.Event('focusout'));
		expect(get('area').hasAttribute('tabindex')).toBe(false);
	});

	const key = (name: string) => {
		const event = new win.Event('keydown', { bubbles: true });
		Object.defineProperty(event, 'key', { value: name });
		get('area').dispatchEvent(event);
	};

	it('is out of the order while Tab is pressed, where Firefox alone would stop on it', () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		try {
			get('area').insertAdjacentHTML('beforeend', '<button>ok</button>');
			const release = attach();
			const area = get('area');
			key('ArrowDown');
			expect(area.hasAttribute('tabindex')).toBe(false);
			key('Tab');
			expect(area.getAttribute('tabindex')).toBe('-1');
			expect(area.hasAttribute('role')).toBe(false);
			vi.advanceTimersByTime(300);
			key('Tab');
			vi.advanceTimersByTime(300);
			expect(area.getAttribute('tabindex')).toBe('-1');
			vi.advanceTimersByTime(200);
			expect(area.hasAttribute('tabindex')).toBe(false);
			key('Tab');
			release();
			expect(area.hasAttribute('tabindex')).toBe(false);
			key('Tab');
			expect(area.hasAttribute('tabindex')).toBe(false);
		} finally {
			vi.useRealTimers();
		}
	});

	it('leaves its own stop in the order, and takes none from an area with the focus', () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		try {
			attach();
			const area = get('area');
			key('Tab');
			expect(area.getAttribute('tabindex')).toBe('0');
			/* A click has focused it, as Firefox lets one. */
			area.insertAdjacentHTML('beforeend', '<button>ok</button>');
			win.dispatchEvent(new win.Event('resize'));
			expect(area.hasAttribute('tabindex')).toBe(false);
			focused = area;
			key('Tab');
			vi.advanceTimersByTime(1000);
			expect(area.getAttribute('tabindex')).toBe('-1');
			focused = page.body;
			area.dispatchEvent(new win.Event('focusout'));
			vi.advanceTimersByTime(1000);
			expect(area.hasAttribute('tabindex')).toBe(false);
		} finally {
			vi.useRealTimers();
		}
	});
});
