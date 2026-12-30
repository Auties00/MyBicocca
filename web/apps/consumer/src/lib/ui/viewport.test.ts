import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	computeDialogBottomOcclusion,
	computeViewportMetrics,
	pageZoom,
	pinchScale,
	syncViewportMetrics,
	shownHeight,
	visiblePart,
	zoomOverFit
} from './viewport.ts';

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

describe('a zoom of the page and one with two fingers', () => {
	/** What brings up a keyboard; a list to choose from is a typing target too, but brings none. */
	class Field {
		isContentEditable = true;
		constructor(readonly localName = 'input') {}
	}

	/** A page laid out `laidOut` px wide, what the browser tells of its visible part, and the scale its tag asks for. */
	function browser(laidOut: number, visualViewport: object | null, focused?: string, asked = 1) {
		const said = new Map<string, string>();
		const probe = { style: {}, isConnected: true, setAttribute() {}, remove() {} };
		vi.stubGlobal('window', { visualViewport, innerHeight: 360, scrollY: 0 });
		vi.stubGlobal('HTMLElement', Field);
		vi.stubGlobal('document', {
			activeElement: focused ? new Field(focused) : null,
			querySelector: () => ({ content: `width=320, initial-scale=${asked}, viewport-fit=cover` }),
			documentElement: {
				clientWidth: laidOut,
				style: { setProperty: (name: string, value: string) => void said.set(name, value) }
			},
			body: { appendChild() {} },
			createElement: () => ({ ...probe, getBoundingClientRect: () => ({ height: 360 }) })
		});
		return said;
	}
	afterEach(() => void vi.unstubAllGlobals());

	it('takes Safari 18.6’s page zoom for none, though its scale is 3', () => {
		browser(222, { width: 222, height: 108, offsetTop: 0, scale: 3 });
		expect(pinchScale()).toBe(1);
	});

	it('tells how much two fingers zoomed, also in a page the browser zooms', () => {
		browser(375, { width: 150, height: 200, offsetTop: 0, scale: 2.5 });
		expect(pinchScale()).toBe(2.5);
		// 300 % by Safari, twice that with fingers.
		browser(222, { width: 111, height: 54, offsetTop: 0, scale: 6 });
		expect(pinchScale()).toBe(2);
	});

	/* Firefox on Android 10, text at 200 %: 320 px drawn at 0.45, enlarged to 0.69 for the PIN field. */
	it('tells a dialog of the zoom of a page fitted to a narrow screen, whose scale stays under 1', () => {
		browser(320, { width: 320, height: 575, offsetTop: 0, scale: 0.45 }, undefined, 0.45);
		expect(zoomOverFit()).toBe(1);
		browser(320, { width: 209.3, height: 191, offsetTop: 196, scale: 0.688 }, 'input', 0.45);
		expect(zoomOverFit()).toBeCloseTo(1.53, 2);
		// Elsewhere it is the zoom two fingers make.
		browser(375, { width: 150, height: 200, offsetTop: 0, scale: 2.5 });
		expect(zoomOverFit()).toBe(2.5);
	});

	it('leaves the keyboard its room there for all the rest: a sheet stands over it', () => {
		const seen = { width: 209.3, height: 191, offsetTop: 96, scale: 0.688 };
		const said = browser(320, seen, 'input', 0.45);
		syncViewportMetrics();
		expect(pinchScale()).toBe(1);
		expect(said.get('--vv-height')).toBe('191px');
		expect(said.get('--vv-bottom')).toBe('73px');
		expect(
			computeDialogBottomOcclusion({
				rectBottom: 575,
				appliedBottomOffset: 0,
				vvOffsetTop: 196,
				vvHeight: 191,
				vvScale: pinchScale()
			})
		).toBe(188);
	});

	/* Firefox 162 there: a page a script scrolled to its end, with the toolbar out. */
	it.each([
		['Firefox', '', 360, ['0px', '0px', '0px']],
		['Firefox, with a keyboard', '', 160, ['0px', '200px', '0px']],
		['Safari, as it tells', 'Apple Computer, Inc.', 360, ['0px', '68px', '68px']]
	])('takes no part above the window for room lost at its foot: %s', (_, vendor, height, sizes) => {
		const said = browser(320, { width: 320, height, offsetTop: -68, scale: 0.45 }, undefined, 0.45);
		vi.stubGlobal('navigator', { vendor });
		syncViewportMetrics();
		const names = ['--vv-top', '--vv-bottom', '--chrome-bottom'];
		expect(names.map((name) => said.get(name))).toEqual(sizes);
	});

	it('takes a page Firefox shows no smaller than at 0.25 for one at rest', () => {
		browser(320, { width: 288, height: 510, offsetTop: 0, scale: 0.25 }, undefined, 0.225);
		expect(zoomOverFit()).toBe(1);
	});

	it('tells none without a zoom, nor where the browser says nothing', () => {
		browser(1265, { width: 1250, height: 800, offsetTop: 0, scale: 1 });
		expect(pinchScale()).toBe(1);
		browser(375, null);
		expect(pinchScale()).toBe(1);
	});

	it('keeps the keyboard’s room in a page Safari 18.6 zooms', () => {
		const said = browser(300, { width: 300, height: 160, offsetTop: 0, scale: 1.25 }, 'input');
		syncViewportMetrics();
		expect(said.get('--vv-height')).toBe('160px');
		expect(said.get('--vv-bottom')).toBe('200px');
	});

	it('does not lift the bars by what Safari 26.5 leaves out of the page it zooms', () => {
		// 300 % on an upright iPhone with Safari's bar out: 113 px told, all of the window in sight.
		const said = browser(130, { width: 130, height: 258, offsetTop: 0, scale: 3 });
		syncViewportMetrics();
		expect(said.get('--chrome-bottom')).toBe('0px');
		expect(said.get('--vv-height')).toBe('360px');
		// Scrolled, it counts the scrolling as well.
		browser(130, { width: 130, height: 258, offsetTop: 60, pageTop: 60, scale: 3 });
		expect(visiblePart()).toMatchObject({ height: 360, offsetTop: 0 });
	});

	it.each<[string, object, string | undefined, string[]]>([
		['scrolled', { height: 258, offsetTop: 60 }, undefined, ['60px', '300px', '0px', '360px']],
		['at most', { height: 258, offsetTop: 102 }, undefined, ['102px', '258px', '0px', '360px']],
		['with all told', { height: 360, offsetTop: 20 }, undefined, ['0px', '360px', '0px', '360px']],
		['typed in', { height: 258, offsetTop: 60 }, 'input', ['60px', '258px', '42px', '258px']]
	])(
		'keeps a sheet in sight where Safari 26.5 moves it up with the page: %s',
		(_, view, focused, sizes) => {
			const said = browser(130, { width: 130, offsetTop: 0, scale: 3, ...view }, focused);
			syncViewportMetrics();
			const names = ['--vv-top', '--vv-height', '--vv-bottom', '--vv-page-height'];
			expect(names.map((name) => said.get(name))).toEqual(sizes);
			expect(`${shownHeight()}px`).toBe(said.get('--vv-height'));
		}
	);

	it('keeps its place and size there under two fingers, the rest a pan away', () => {
		const said = browser(130, { width: 65, height: 129, offsetTop: 60, scale: 6 });
		syncViewportMetrics();
		const names = ['--vv-top', '--vv-height', '--vv-page-height'];
		expect(names.map((name) => said.get(name))).toEqual(['0px', '720px', '720px']);
		expect(shownHeight()).toBe(360);
	});

	it('does so with a list to choose from in focus, which brings no keyboard', () => {
		browser(130, { width: 130, height: 258, offsetTop: 0, scale: 3 }, 'select');
		expect(visiblePart().height).toBe(360);
	});

	it.each([1.25, 1.5, 2, 3])(
		'knows a keyboard from a toolbar in a page zoomed %d times',
		(scale) => {
			// 250 px of the screen, and 90: fewer of the page's, the more it is zoomed.
			const lift = (hidden: number) => {
				const view = { width: 200, height: 360 - hidden / scale, offsetTop: 0, scale };
				const said = browser(200, view, 'input');
				syncViewportMetrics();
				return parseInt(said.get('--chrome-bottom') ?? '');
			};
			expect(lift(250)).toBe(0);
			expect(lift(90)).toBe(Math.round(90 / scale));
		}
	);

	it('tells the page’s zoom from the fingers’ on top of it', () => {
		// On its side at 125 %, then pinched (Safari 18.6 on the rented Mac): the window shrinks too.
		browser(534, { width: 534, height: 260, offsetTop: 0, scale: 1.25 });
		expect(pageZoom()).toBe(1.25);
		const pinched = { width: 194, height: 50, offsetTop: 70, pageTop: 70, scale: 3.368 };
		browser(534, pinched);
		expect(pageZoom()).toBeCloseTo(1.22, 1);
		expect(visiblePart()).toEqual({ height: 360, offsetTop: 70, pageTop: 70 });
		browser(667, { width: 273, height: 133, offsetTop: 81, scale: 2.395 });
		expect(pageZoom()).toBe(1);
	});

	it('goes by the browser in a page that is not zoomed, or zoomed with fingers', () => {
		const shown = { width: 390, height: 300, offsetTop: 0, scale: 1 };
		const said = browser(390, shown);
		syncViewportMetrics();
		expect(said.get('--chrome-bottom')).toBe('60px');
		const pinched = { width: 150, height: 200, offsetTop: 30, scale: 2.5 };
		browser(375, pinched);
		expect(visiblePart()).toBe(pinched);
	});
});
