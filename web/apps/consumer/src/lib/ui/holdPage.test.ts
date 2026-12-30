import { afterEach, describe, expect, it, vi } from 'vitest';
import { holdPage } from './holdPage.ts';

describe('the page while a form gives way to what it opened', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('keeps its height until the change was drawn, and is then as high as what it holds', () => {
		const main = { offsetHeight: 776, style: { minBlockSize: '' } };
		const frames: (() => void)[] = [];
		vi.stubGlobal('document', { querySelector: () => main });
		vi.stubGlobal('requestAnimationFrame', (frame: () => void) => frames.push(frame));
		holdPage();
		expect(main.style.minBlockSize).toBe('776px');
		frames.shift()!();
		expect(main.style.minBlockSize).toBe('776px');
		frames.shift()!();
		expect(main.style.minBlockSize).toBe('');
		expect(frames).toEqual([]);
	});

	it('is left alone where there is none', () => {
		vi.stubGlobal('document', { querySelector: () => null });
		expect(() => holdPage()).not.toThrow();
	});
});
