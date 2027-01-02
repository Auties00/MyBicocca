import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// Loaded once here: on a busy PC the first took longer than a test may.
await import('./underThumb.ts');

/** As measured in Firefox 115 on a phone 320 px wide: 400 px of page beside its bar, 449 without it. */
const LOW = 400;
const FULL = 449;
const BAR = 57;

const news = { resize: new Set<() => void>(), scroll: new Set<() => void>() };
const marked = new Set<() => void>();
/** How often it set its own writes aside. */
let taken = 0;
/** The page's height, how far it is scrolled, and where this browser takes a bar at the foot to be. */
let page = {
	height: 1008,
	scrolled: 0,
	misplaces: true,
	gap: 0,
	sticks: 'sticky',
	more: 0,
	from: 0
};
let window: { innerHeight: number };
let document: Document;

const find = (css: string) => {
	const element = document.querySelector<HTMLElement>(css);
	if (!element) throw new Error(`No ${css}`);
	return element;
};
const tell = (what: 'resize' | 'scroll') => news[what].forEach((run) => run());
const fold = () => {
	window.innerHeight = FULL;
	tell('resize');
};
const scrollTo = (to: number) => {
	page.scrolled = to;
	tell('scroll');
};
const attach = async () => (await import('./underThumb.ts')).underThumb(find('.bar'));
/** Where the button is, and how what holds it is placed. */
const holder = () => find('button').parentElement!;
const styleOf = (element: Element) => (element as HTMLElement).style;

beforeEach(() => {
	vi.resetModules();
	for (const heard of [news.resize, news.scroll, marked]) heard.clear();
	page = { height: 1008, scrolled: 0, misplaces: true, gap: 0, sticks: 'sticky', more: 0, from: 0 };
	document = parseHTML(
		`<!doctype html><html><body><main><div class="page"><p>text</p><div class="bar"><button>on</button></div><!--end--></div><dialog></dialog></main></body></html>`
	).document as unknown as Document;
	window = Object.assign(
		{ innerHeight: LOW },
		{
			addEventListener: (what: 'resize' | 'scroll', run: () => void) => news[what].add(run),
			removeEventListener: (what: 'resize' | 'scroll', run: () => void) => news[what].delete(run)
		}
	);
	Object.defineProperty(document.documentElement, 'clientHeight', {
		configurable: true,
		value: LOW
	});
	const position = (element: Element) => styleOf(element).position || page.sticks;
	const Element = document.body.constructor;
	Object.defineProperties(Object.getPrototypeOf(Element.prototype), {
		offsetHeight: { configurable: true, get: () => BAR },
		getBoundingClientRect: {
			configurable: true,
			value(this: Element) {
				if (this.className !== 'bar') return { left: 100, height: window.innerHeight + page.more };
				const own = page.height - page.scrolled;
				const foot = (page.misplaces ? LOW : window.innerHeight) - page.gap;
				return {
					left: 0,
					width: 320,
					bottom: position(this) === 'sticky' ? Math.min(own, Math.max(foot, page.from)) : own
				};
			}
		}
	});
	vi.stubGlobal('document', document);
	vi.stubGlobal('window', window);
	vi.stubGlobal('HTMLElement', document.defaultView?.HTMLElement);
	vi.stubGlobal('CSS', { supports: (name: string) => name === '-moz-appearance' });
	vi.stubGlobal('ResizeObserver', undefined);
	vi.stubGlobal('getComputedStyle', (element: Element) => ({
		position: position(element),
		bottom: `${page.gap}px`,
		getPropertyValue: () => (element.className === 'page' ? 'inline-size' : 'normal')
	}));
	vi.stubGlobal(
		'MutationObserver',
		class {
			constructor(readonly run: () => void) {}
			observe() {
				marked.add(this.run);
			}
			takeRecords() {
				taken++;
				return [];
			}
			disconnect() {
				marked.delete(this.run);
			}
		}
	);
});
afterEach(() => vi.unstubAllGlobals());

it('is fixed at the foot once Firefox takes its taps where it stood before', async () => {
	page.gap = 10;
	await attach();
	expect(holder()).toBe(find('.page > .bar'));
	fold();
	const copy = holder();
	expect(copy.parentElement!.tagName).toBe('MAIN');
	expect(copy.className).toBe('bar');
	expect(styleOf(copy).position).toBe('fixed');
	expect(copy.getAttribute('style')).toContain('auto auto 10px 0px');
	// Its room in the page stays.
	expect(
		styleOf(find('.page > .bar')).blockSize || find('.page > .bar').getAttribute('style')
	).toContain(`${BAR}px`);
});

it('goes with the page’s end where that is over the foot, and is fixed again below it', async () => {
	page.height = 1100;
	await attach();
	fold();
	expect(holder().parentElement!.tagName).toBe('MAIN');
	scrollTo(700);
	expect(holder()).toBe(find('.page > .bar'));
	expect(styleOf(holder()).position).toBe('relative');
	expect(document.querySelectorAll('.bar')).toHaveLength(1);
	scrollTo(300);
	expect(holder().parentElement!.tagName).toBe('MAIN');
});

it('goes by where the foot is, not by the height Firefox tells', async () => {
	// 481 told of 494 px, Firefox 128.
	page.more = 13;
	page.height = 1000;
	await attach();
	fold();
	scrollTo(1000 - (FULL + 6));
	expect(holder()).toBe(find('.page > .bar'));
	scrollTo(1000 - (FULL + 13));
	expect(holder().parentElement!.tagName).toBe('MAIN');
});

it('goes with the page while the keyboard is there, behind which Firefox leaves what is fixed', async () => {
	page.gap = 10;
	await attach();
	fold();
	page.more = 200;
	window.innerHeight = FULL - 200;
	tell('resize');
	expect(holder()).toBe(find('.page > .bar'));
	expect(styleOf(holder()).position).toBe('relative');
	page.more = 0;
	fold();
	expect(holder().getAttribute('style')).toContain('auto auto 10px 0px');
});

it('stands at the page’s end while all of the page fits the window', async () => {
	page.height = 441;
	await attach();
	fold();
	expect(holder()).toBe(find('.page > .bar'));
	expect(styleOf(holder()).position).toBe('relative');
});

it('is back where its style lets go of it (pinIfRoom), with nothing left on it', async () => {
	await attach();
	fold();
	page.sticks = 'relative';
	marked.forEach((run) => run());
	expect(holder()).toBe(find('.page > .bar'));
	expect(holder().getAttribute('style') ?? '').toBe('');
	expect(document.querySelectorAll('.bar')).toHaveLength(1);
});

it('follows how much of it its style lets go, as Tab reaches the quiz’s row', async () => {
	page.gap = -60;
	await attach();
	fold();
	expect(holder().getAttribute('style')).toContain('auto auto -60px 0px');
	page.gap = 0;
	const before = taken;
	marked.forEach((run) => run());
	expect(holder().getAttribute('style')).toContain('auto auto 0px 0px');
	// Else it would tell itself without end.
	expect(taken).toBeGreaterThan(before);
});

it('is judged once the heights have settled, not as a keyboard goes', async () => {
	await attach();
	// The window is told full again while the page is still laid out over the keyboard.
	Object.defineProperty(document.documentElement, 'clientHeight', { value: 179 });
	page.misplaces = false;
	fold();
	expect(holder()).toBe(find('.page > .bar'));
	Object.defineProperty(document.documentElement, 'clientHeight', { value: LOW });
	page.misplaces = true;
	// No resize follows.
	scrollTo(100);
	expect(holder().parentElement!.tagName).toBe('MAIN');
});

it.each([true, false])(
	'is judged while Firefox’s bar is not quite away too (misplaced: %s)',
	async (misplaces) => {
		page.misplaces = misplaces;
		await attach();
		// What is fixed is still laid out by the lower height.
		page.more = LOW - FULL;
		fold();
		expect(holder() !== find('.page > .bar')).toBe(misplaces);
		if (!misplaces) expect(styleOf(holder()).position).toBeFalsy();
	}
);

it('is not judged where what it stands in starts below the foot', async () => {
	page.from = 600;
	await attach();
	fold();
	expect(holder()).toBe(find('.page > .bar'));
	page.from = 0;
	scrollTo(100);
	expect(holder().parentElement!.tagName).toBe('MAIN');
});

it('hears of the fault another bar has shown', async () => {
	const first = find('.bar');
	const second = first.cloneNode(true) as HTMLElement;
	// At its page's end as the browser's bar goes: it says nothing.
	let end = LOW;
	find('main').append(second);
	Object.defineProperty(second, 'getBoundingClientRect', {
		value: () => ({
			left: 0,
			width: 320,
			bottom: styleOf(second).position ? end : Math.min(end, LOW)
		})
	});
	const { underThumb } = await import('./underThumb.ts');
	underThumb(second);
	underThumb(first);
	fold();
	expect(first.querySelector('button')).toBeNull();
	end = 1008;
	scrollTo(50);
	expect(second.querySelector('button')).toBeNull();
});

it('is asked no more where it was found sound, though the height is told too small', async () => {
	page.gap = 10;
	const bar = find('.bar');
	let asked = 0;
	Object.defineProperty(bar, 'getBoundingClientRect', {
		value: () => {
			asked++;
			const own = page.height - page.scrolled;
			return {
				left: 0,
				width: 320,
				bottom: styleOf(bar).position ? own : Math.min(own, FULL + 12 - 10)
			};
		}
	});
	await attach();
	page.more = LOW - FULL;
	fold();
	asked = 0;
	for (let step = 1; step <= 20; step++) scrollTo(step);
	expect(holder()).toBe(bar);
	expect(asked).toBe(0);
});

it('knows its own buttons in the copy too', async () => {
	const { inBar } = await import('./underThumb.ts');
	const stop = await attach();
	const bar = find('.page > .bar');
	const button = find('button');
	fold();
	expect(bar.contains(button)).toBe(false);
	expect(inBar(bar, button)).toBe(true);
	expect(inBar(bar, find('p'))).toBe(false);
	expect(inBar(bar, null)).toBe(false);
	stop?.();
	expect(inBar(bar, button)).toBe(true);
});

it('stays as it is where the browser takes the taps where the bar is seen', async () => {
	page.misplaces = false;
	const before = find('main').innerHTML;
	await attach();
	fold();
	// No more is asked, whatever the page does then.
	page.misplaces = true;
	fold();
	scrollTo(200);
	expect(find('main').innerHTML.replace(' style=""', '')).toBe(before);
});

it('is judged only while it sticks: at the page’s end it says nothing', async () => {
	page.height = LOW;
	await attach();
	fold();
	expect(holder()).toBe(find('.page > .bar'));
	page.height = 1008;
	fold();
	expect(holder().parentElement!.tagName).toBe('MAIN');
});

it('leaves nothing behind when its component goes', async () => {
	const stop = await attach();
	fold();
	find('.page').remove();
	stop?.();
	expect(document.querySelector('.bar')).toBeNull();
	expect(news.resize.size + news.scroll.size + marked.size).toBe(0);
});

/* What sticks to the window's foot in the app: `pinIfRoom` brings it along, the setup's is not pinned by it. */
it.each([
	[
		'lib/features/auth/components/OnboardingFlow.svelte',
		/class="dock-wrap" \{@attach underThumb\}/
	],
	[
		'lib/features/auth/components/OnboardingFlow.svelte',
		/class="card-dock" \{@attach pinIfRoom\(\)\}/
	],
	['lib/features/quiz/components/AttemptDock.svelte', /\{@attach pinIfRoom\(0, true\)\}/],
	['lib/ui/ActionBar.svelte', /\{@attach pinIfRoom\(GAP\)\}/],
	['lib/ui/pinIfRoom.ts', /underThumb\(bar\)/]
])('%s has it', async (file, how) => {
	const { readFileSync } = await import('node:fs');
	expect(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8')).toMatch(how);
});
