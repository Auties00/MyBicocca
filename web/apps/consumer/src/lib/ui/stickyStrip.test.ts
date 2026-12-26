import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { filterStrip, onStickyStrip, stickyStrip, stickyStripHeight } from './stickyStrip.ts';

// The parser's library loads here: on a busy PC that took longer than a hook may (11.6 s).
new DOMParser().parseFromString('<body></body>', 'text/html');

// The ResizeObserver the attachment makes, run by hand (Node lays nothing out), and a page of the
// test's own: the attachment writes on its root. Each test takes back every strip it put up.
const resized: (() => void)[] = [];
vi.stubGlobal(
	'ResizeObserver',
	class {
		constructor(run: () => void) {
			resized.push(run);
		}
		observe() {}
		unobserve() {}
		disconnect() {}
	}
);
const resize = () => resized.forEach((run) => run());

/** A strip `height` px tall, which the test can grow. */
function strip(height: number) {
	const element = document.createElement('div');
	let now = height;
	Object.defineProperty(element, 'offsetHeight', { configurable: true, get: () => now });
	return { element, grow: (to: number) => (now = to) };
}

/** The root's `--sticky-strip`, '' when none (linkedom answers undefined for a removed property). */
const declared = () => document.documentElement.style.getPropertyValue('--sticky-strip') || '';

/** Attaches, and gives back the function that takes the strip down. */
function attach(element: HTMLElement, as = stickyStrip) {
	const detach = as(element);
	if (typeof detach !== 'function') throw Error('stickyStrip gave nothing to take the strip down');
	return detach;
}

describe('stickyStrip', () => {
	beforeEach(() => {
		vi.stubGlobal('document', new DOMParser().parseFromString('<body></body>', 'text/html'));
	});

	it("declares a strip's height for the scroll padding, follows it, and takes it back", () => {
		const tabs = strip(52);
		const detach = attach(tabs.element);
		expect(declared()).toBe('52px');
		tabs.grow(44);
		resize();
		expect(declared()).toBe('44px');
		detach();
		expect(declared()).toBe('');
	});

	it('takes the tallest of the strips shown, and the other once one goes', () => {
		const tabs = strip(52);
		const search = strip(68);
		const detachTabs = attach(tabs.element);
		const detachSearch = attach(search.element);
		expect(declared()).toBe('68px');
		detachSearch();
		expect(declared()).toBe('52px');
		detachTabs();
		expect(declared()).toBe('');
	});

	it("counts a strip of filters for the bars' room, and leaves the scroll padding alone", () => {
		const heard = vi.fn();
		const stop = onStickyStrip(heard);
		const filters = strip(61);
		const detachFilters = attach(filters.element, filterStrip);
		expect(stickyStripHeight()).toBe(61);
		expect(declared()).toBe('');
		const detachTabs = attach(strip(52).element);
		expect(stickyStripHeight()).toBe(61);
		expect(declared()).toBe('52px');
		detachTabs();
		heard.mockClear();
		filters.grow(88);
		resize();
		expect(heard).toHaveBeenCalled();
		expect(stickyStripHeight()).toBe(88);
		detachFilters();
		expect(stickyStripHeight()).toBe(0);
		stop();
	});
});

/*
 * The degree courses over the results stuck without declaring it: the shell counted its own bars alone
 * and kept them, on a phone on its side 249 px high, with 62 px of the page between them.
 */
it.each([
	['ui/PageHeader.svelte', 'filterStrip'],
	['features/course/components/CourseLayout.svelte', 'stickyStrip'],
	['features/elearning/components/catalog/CatalogView.svelte', 'stickyStrip']
])('a strip that joins the top bar declares its height: %s', (component, as) => {
	const source = readFileSync(new URL(`../${component}`, import.meta.url), 'utf8');
	const tag = /<div\b(?:(?!<div\b)[^])*?data-sticky-join(?:(?!<)[^])*/.exec(source)![0];
	expect(tag).toMatch(new RegExp(`\\{@attach [^}]*\\b${as}\\b[^}]*\\}`));
});
