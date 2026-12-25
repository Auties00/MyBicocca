import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fitNames, STEPS } from './tabNames.ts';

/** The four names' widths, in px, about those in Italian at the design's size. */
const NAMES = [58, 56, 36, 40];

/**
 * A tab bar in a page `width` px wide, laid out by hand as TabBar's styles do (Node lays nothing out):
 * equal tabs, or each as wide as its name, and narrower letters.
 */
function bar(width: number, widths = NAMES) {
	const page = { width, widths: [...widths] };
	const dataset: { names?: string } = {};
	const has = (word: string) => dataset.names?.split(' ').includes(word) ?? false;
	const words = (i: number) => page.widths[i] * (has('narrowest') ? 0.8 : has('narrow') ? 0.9 : 1);
	const inner = () => (has('close') ? page.width - 12 : page.width - 28);
	const room = (i: number) => {
		if (!has('packed')) return inner() / 4 - (has('close') ? 4 : 12);
		const all = page.widths.reduce((sum, _, at) => sum + words(at) + 6, 0);
		return words(i) + Math.min(0, (inner() - all) / 4);
	};
	const names = NAMES.map((_, i) => ({
		i,
		getBoundingClientRect: () => ({ width: Math.min(words(i), room(i)) }),
		get clientWidth() {
			return Math.round(Math.min(words(i), room(i)));
		},
		get scrollWidth() {
			return Math.round(words(i));
		}
	}));
	const news = new EventTarget();
	const fonts = new EventTarget();
	const resized = new Set<() => void>();
	const written = new Map<unknown, () => void>();
	const root = {
		get clientWidth() {
			return page.width;
		}
	};
	const head = {};
	vi.stubGlobal('document', {
		documentElement: root,
		head,
		fonts,
		createRange: () => {
			let held = 0;
			return {
				selectNodeContents: (name: (typeof names)[number]) => (held = name.i),
				getBoundingClientRect: () => ({ width: words(held) })
			};
		}
	});
	vi.stubGlobal('addEventListener', news.addEventListener.bind(news));
	vi.stubGlobal('removeEventListener', news.removeEventListener.bind(news));
	const observer = (hear: (run: () => void, what: unknown) => void, forget: () => void) =>
		class {
			constructor(private readonly run: () => void) {}
			observe(what: unknown) {
				hear(this.run, what);
			}
			disconnect() {
				forget();
			}
		};
	vi.stubGlobal(
		'ResizeObserver',
		observer(
			(run) => resized.add(run),
			() => resized.clear()
		)
	);
	vi.stubGlobal(
		'MutationObserver',
		observer(
			(run, what) => written.set(what, run),
			() => written.clear()
		)
	);
	const nav = { dataset, querySelectorAll: () => names };
	const stop = fitNames(nav as unknown as HTMLElement);
	return {
		step: () => STEPS.indexOf((dataset.names ?? '') as (typeof STEPS)[number]),
		cut: () => names.filter((name) => name.scrollWidth > name.clientWidth).length,
		resize: (to: number) => {
			page.width = to;
			resized.forEach((run) => run());
		},
		/** The names change, and who may tell of it: the bar, the page's head, its fonts, the text size. */
		rename: (to: number[], by: 'bar' | 'head' | 'fonts' | 'size') => {
			page.widths = to;
			if (by === 'bar') written.get(nav)?.();
			if (by === 'head') written.get(head)?.();
			if (by === 'fonts') fonts.dispatchEvent(new Event('loadingdone'));
			if (by === 'size') news.dispatchEvent(new Event('mybicocca:textsize'));
		},
		stop: () => stop?.()
	};
}

afterEach(() => vi.unstubAllGlobals());

describe("the tab bar's names", () => {
	it('leave the bar as it is designed where they stand whole', () => {
		expect(bar(390).step()).toBe(0);
	});

	it('take one step after the other as the window narrows, and none that is not needed', () => {
		const { step, cut, resize } = bar(390);
		const taken: number[] = [];
		for (let width = 390; width >= 120; width--) {
			resize(width);
			if (step() !== taken.at(-1)) taken.push(step());
			if (step() < STEPS.length - 1) expect(cut()).toBe(0);
		}
		expect(taken).toEqual([0, 1, 2, 3, 4, 5]);
		// An upright phone at 150% keeps them; at 300% there is no room, whatever is given up.
		resize(260);
		expect(step()).toBeLessThan(STEPS.length - 1);
		resize(130);
		expect(STEPS[step()]).toContain('icons');
		resize(390);
		expect(step()).toBe(0);
	});

	it('stand whole in English too, where the second is the longest', () => {
		const { cut, step, resize } = bar(390, [48, 56, 23, 45]);
		for (let width = 390; width >= 120; width--) {
			resize(width);
			if (step() < STEPS.length - 1) expect(cut()).toBe(0);
		}
	});

	it('go for half a pixel too little', () => {
		const needed = 4 * (58 + 12) + 28;
		expect(bar(needed).step()).toBe(0);
		expect(bar(needed - 2).step()).toBe(1);
	});

	it.each(['bar', 'head', 'fonts', 'size'] as const)(
		'are looked at anew when they grow or shrink, as the %s tells',
		(by) => {
			const { step, rename } = bar(320);
			expect(step()).toBe(0);
			rename([90, 90, 90, 90], by);
			expect(step()).toBe(STEPS.length - 1);
			rename(NAMES, by);
			expect(step()).toBe(0);
		}
	);

	it('are followed no longer once the bar is gone', () => {
		const { step, resize, rename, stop } = bar(390);
		stop();
		resize(130);
		for (const by of ['bar', 'head', 'fonts', 'size'] as const) rename([90, 90, 90, 90], by);
		expect(step()).toBe(0);
	});

	it('are still read out where only the icons show, and never set in smaller letters', () => {
		const styles = readFileSync(new URL('./TabBar.svelte', import.meta.url), 'utf8');
		const steps = [...styles.matchAll(/(\.tabbar:global\(\[data-names[^{]*)\{([^}]*)\}/g)];
		const icons = steps.find(([, name]) => /icons'\]\) \.label/.test(name));
		// `display: none` and `visibility: hidden` would take the link its name.
		expect(icons?.[2].trim()).toBe('opacity: 0;');
		expect(steps.map(([, , rule]) => rule).join()).not.toMatch(/font-size|font:/);
	});
});
