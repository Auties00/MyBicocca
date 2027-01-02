import { describe, expect, it, vi } from 'vitest';
import { takeScroll } from './sheetScroll.ts';

/** The map's box, scrolled by the browser, with a list scrolled to `list`. */
function scrolled(by: number, list: number) {
	const level = { scrollTop: 0 };
	const body = { scrollTop: list, closest: () => level };
	const box = { scrollTop: by, querySelector: () => body };
	return { box: box as unknown as HTMLElement, body, level };
}

describe('a scroll of the box round the sheet by the browser itself', () => {
	it('raises the lowered sheet and puts the box back; the list stays where it was scrolled to', async () => {
		const { box, body, level } = scrolled(316, 120);
		const raise = vi.fn(async () => {});
		await takeScroll(box, true, raise);
		expect(raise).toHaveBeenCalledOnce();
		expect([box.scrollTop, body.scrollTop, level.scrollTop]).toEqual([0, 120, 0]);
	});

	it('hands the scroll to the level where the head scrolls with the list', async () => {
		const { box, body, level } = scrolled(316, 120);
		await takeScroll(box, true, async () => void (body.scrollTop = 0));
		expect(level.scrollTop).toBe(120);
	});

	it('only puts the box back where the sheet is up already, or there is none', async () => {
		const { box } = scrolled(50, 0);
		const raise = vi.fn(async () => {});
		await takeScroll(box, false, raise);
		expect(box.scrollTop).toBe(0);
		expect(raise).not.toHaveBeenCalled();
	});

	it('does nothing for the scroll back to its place', async () => {
		const raise = vi.fn(async () => {});
		await takeScroll(scrolled(0, 120).box, true, raise);
		expect(raise).not.toHaveBeenCalled();
	});
});
