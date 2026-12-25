import { describe, expect, it } from 'vitest';
import { computeDialogBottomOcclusion, computeViewportMetrics } from './viewport.ts';

describe('computeViewportMetrics', () => {
	it('keeps a visible height under 100 pixels as it is', () => {
		expect(
			computeViewportMetrics({ fixedHeight: 83, vvHeight: 83, vvOffsetTop: 0, vvScale: 1 }).vvHeight
		).toBe(83);
	});

	it('never makes a visible height of a fraction of a pixel 0', () => {
		expect(
			computeViewportMetrics({ fixedHeight: 83, vvHeight: 0.3, vvOffsetTop: 0, vvScale: 1 })
				.vvHeight
		).toBe(1);
	});

	it('reports zero occlusion when fixed and visual viewports match', () => {
		expect(
			computeViewportMetrics({
				fixedHeight: 844,
				vvHeight: 844,
				vvOffsetTop: 0,
				vvScale: 1
			})
		).toEqual({
			vvTop: 0,
			vvBottom: 0,
			vvHeight: 844,
			chromeBottom: 0,
			keyboardOpen: false
		});
	});

	it('classifies small bottom occlusion (Safari/Chrome bottom toolbar) as chromeBottom', () => {
		expect(
			computeViewportMetrics({
				fixedHeight: 844,
				vvHeight: 760,
				vvOffsetTop: 0,
				vvScale: 1
			})
		).toEqual({
			vvTop: 0,
			vvBottom: 84,
			vvHeight: 760,
			chromeBottom: 84,
			keyboardOpen: false
		});
	});

	it('classifies tall bottom occlusion (mobile virtual keyboard) without moving persistent chrome', () => {
		expect(
			computeViewportMetrics({
				fixedHeight: 844,
				vvHeight: 500,
				vvOffsetTop: 0,
				vvScale: 1
			})
		).toEqual({
			vvTop: 0,
			vvBottom: 344,
			vvHeight: 500,
			chromeBottom: 0,
			keyboardOpen: true
		});
	});

	/* As the app read them on iPhones, all but the last: the top, height and bottom of what shows. */
	it.each([
		['iOS 26.5, upright, the page moved up for a field', 211, 375, 59, true],
		['iOS 26.0, on its side, the page moved up', 135, 99, 94, true],
		['iOS 15.5, on its side', 22, 108, 185, true],
		['iOS 26.0, on its side, the keyboard gone and the page still moved', 64, 264, 0, false],
		['a tall toolbar', 0, 734, 110, false]
	])('tells a keyboard from a toolbar: %s', (_, vvTop, vvHeight, vvBottom, keyboardOpen) => {
		const fixedHeight = vvTop + vvHeight + vvBottom;
		expect(
			computeViewportMetrics({ fixedHeight, vvHeight, vvOffsetTop: vvTop, vvScale: 1 })
		).toEqual({
			vvTop,
			vvBottom,
			vvHeight,
			chromeBottom: keyboardOpen ? 0 : vvBottom,
			keyboardOpen
		});
	});

	it('ignores offsets while pinch-zoomed', () => {
		expect(
			computeViewportMetrics({
				fixedHeight: 844,
				vvHeight: 562.67,
				vvOffsetTop: 40,
				vvScale: 1.5
			})
		).toEqual({
			vvTop: 0,
			vvBottom: 0,
			vvHeight: 844,
			chromeBottom: 0,
			keyboardOpen: false
		});
	});

	it('leaves what the keyboard takes out of the height at any zoom', () => {
		const height = (vvHeight: number, vvScale: number) =>
			computeViewportMetrics({ fixedHeight: 844, vvHeight, vvOffsetTop: 0, vvScale }).vvHeight;
		expect(height(500, 1)).toBe(500);
		expect(height(250, 2)).toBe(500);
		expect(height(0, 2)).toBe(100);
	});
});

describe('computeDialogBottomOcclusion', () => {
	it('detects top-layer dialog falling behind Safari bottom toolbar and stabilizes across recalculations', () => {
		// Initial pass: top-layer dialog sits at 844 while visualViewport ends at 764 (80px bar).
		const first = computeDialogBottomOcclusion({
			rectBottom: 844,
			appliedBottomOffset: 0,
			vvOffsetTop: 0,
			vvHeight: 764,
			vvScale: 1
		});
		expect(first).toBe(80);

		// Second pass after lifting dialog by 80px: rect.bottom is now 764 -> remains stable at 80px.
		const second = computeDialogBottomOcclusion({
			rectBottom: 764,
			appliedBottomOffset: 80,
			vvOffsetTop: 0,
			vvHeight: 764,
			vvScale: 1
		});
		expect(second).toBe(80);

		// Third pass after Safari toolbar collapses: visualViewport grows back to 844 -> resets to 0px.
		const third = computeDialogBottomOcclusion({
			rectBottom: 764,
			appliedBottomOffset: 80,
			vvOffsetTop: 0,
			vvHeight: 844,
			vvScale: 1
		});
		expect(third).toBe(0);
	});
});
