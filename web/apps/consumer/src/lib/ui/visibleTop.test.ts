import { describe, expect, it } from 'vitest';
import { computeDialogBottomOcclusion, computeViewportMetrics } from './viewport.ts';
import { visibleTop } from './visibleTop.ts';

/** How far up a sheet at the bottom of the window has to go: its rect as the browser gives it. */
const lift = (
	sheetBottom: number,
	viewport: { pageTop: number; offsetTop: number },
	scrollY: number,
	height: number
) =>
	computeDialogBottomOcclusion({
		rectBottom: sheetBottom,
		appliedBottomOffset: 0,
		vvOffsetTop: visibleTop(viewport, scrollY),
		vvHeight: height,
		vvScale: 1
	});

describe('visibleTop', () => {
	/* Read on iOS 26.0, a phone on its side with the keys up: the window 328 px high, 99 of them seen. */
	const [fixedHeight, vvHeight, vvOffsetTop] = [328, 99, 135];
	const covered = computeViewportMetrics({
		fixedHeight,
		vvHeight,
		vvOffsetTop,
		vvScale: 1
	}).vvBottom;

	it('lifts a sheet above the keys where Safari counts rects from the visible top', () => {
		expect(covered).toBe(94);
		expect(
			lift(fixedHeight - vvOffsetTop, { pageTop: 376, offsetTop: vvOffsetTop }, 376, vvHeight)
		).toBe(covered);
	});

	it('lifts it as much where rects count from the top of the window, as the standard has it', () => {
		expect(
			lift(fixedHeight, { pageTop: 376 + vvOffsetTop, offsetTop: vvOffsetTop }, 376, vvHeight)
		).toBe(covered);
	});

	it('takes no part in a bounce past either end of the page', () => {
		expect(visibleTop({ pageTop: 0, offsetTop: 0 }, -40)).toBe(0);
		expect(visibleTop({ pageTop: 0, offsetTop: 135 }, 40)).toBe(0);
	});
});
