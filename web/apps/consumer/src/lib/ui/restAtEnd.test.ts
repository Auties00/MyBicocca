import { expect, it, vi } from 'vitest';
import { restAtEnd } from './restAtEnd.ts';

it('a bar stands at the page’s end while the page fits, and sticks while it is longer than the window', () => {
	const page = { scrollHeight: 441 };
	const resizes = new Set<() => void>();
	const window = {
		innerHeight: 400,
		addEventListener: (_: string, run: () => void) => resizes.add(run),
		removeEventListener: (_: string, run: () => void) => resizes.delete(run)
	};
	vi.stubGlobal('window', window);
	vi.stubGlobal('document', { documentElement: page, body: {} });
	vi.stubGlobal('ResizeObserver', undefined);
	const marks = new Set<string>();
	const bar = {
		toggleAttribute: (name: string, on: boolean) => (on ? marks.add(name) : marks.delete(name))
	} as unknown as HTMLElement;
	const stop = restAtEnd(bar);
	expect(marks.has('data-at-end')).toBe(false);
	// Firefox's bar folds away: a window of 449.8 px is told as 449, and the page fills it.
	Object.assign(window, { innerHeight: 449 });
	page.scrollHeight = 450;
	for (const run of resizes) run();
	expect(marks.has('data-at-end')).toBe(true);
	Object.assign(window, { innerHeight: 400 });
	for (const run of resizes) run();
	expect(marks.has('data-at-end')).toBe(false);
	if (stop) stop();
	expect(resizes.size).toBe(0);
	vi.unstubAllGlobals();
});
