import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { clipped } from './input.ts';
import { Unsupported } from '../device.ts';
import { BrowserSettings, forcedColorsNotApplied, setViewport } from './settings.ts';

/**
 * A window of a browser as settings.ts drives it: every command it gets, in order. `bars` are the
 * browser's real ones, which a test may grow after the start (an infobar); the page reads the window
 * less them, or the emulated size. `tallest`: a window manager that keeps the window no taller.
 * `late`: the page heights the first readings give before the page has its window's. `slide`: the bars'
 * height at each reading, while one slides in. `topIn`: their height in a window that high.
 */
function fakeWindow(
	engine: 'chromium' | 'firefox',
	{
		headless = false,
		tallest = Infinity,
		barAfter,
		late = [],
		slide = [],
		topIn
	}: {
		headless?: boolean;
		tallest?: number;
		barAfter?: { reads: number; top: number };
		late?: number[];
		slide?: number[];
		topIn?: (height: number) => number;
	} = {}
) {
	const commands: string[] = [];
	const notes: string[] = [];
	let reads = 0;
	let rect = { x: 0, y: 0, width: 1280, height: 800 };
	const bars = { left: 12, top: 80 };
	const emulated = { width: 0, height: 0 };
	const session = {
		isBidi: engine === 'firefox',
		getWindowRect: async () => ({ ...rect }),
		setWindowRect: async (x: number, y: number, width: number, height: number) => {
			commands.push(`window ${x},${y} ${width}×${height}`);
			rect = { x, y, width, height: Math.min(height, tallest) };
		},
		// METRICS: the page's size, its pixel ratio, the screen. A bar may come after some readings.
		executeScript: async () => {
			reads++;
			if (barAfter && reads > barAfter.reads) bars.top = barAfter.top;
			bars.top = slide.shift() ?? topIn?.(rect.height) ?? bars.top;
			return metrics();
		}
	};
	const metrics = () => [
			emulated.width || rect.width - 2 * bars.left,
			late.shift() ?? (emulated.height || rect.height - bars.top - bars.left),
			1,
			1920,
			1080,
			1920,
			1040,
			0,
			0
		];
	Object.assign(session, {
		browsingContextSetViewport: async (p: { viewport: { width: number; height: number } | null }) => {
			commands.push(`viewport ${p.viewport ? `${p.viewport.width}×${p.viewport.height}` : 'none'}`);
		}
	});
	const window = {
		engine,
		handle: 'page',
		usual: { width: 1280, height: 800 },
		headless,
		viewportOffset: { left: 12, top: 80 },
		live: () => session as unknown as WebdriverIO.Browser,
		on: async () => session as unknown as WebdriverIO.Browser,
		note: (text: string) => notes.push(text),
		cdp: async <T>(command: string, params?: { width?: number; height?: number }) => {
			commands.push(params?.width ? `${command} ${params.width}×${params.height}` : command);
			emulated.width = params?.width ?? 0;
			emulated.height = params?.height ?? 0;
			return undefined as T;
		}
	};
	return { window, commands, bars, notes, reads: () => reads };
}

describe('a window on a screen', () => {
	it('grows to show an emulated viewport whole below the bars, then is the usual window again', async () => {
		const settings = new BrowserSettings('chromium', undefined, undefined, 1);
		settings.room = { x: 0, y: 0, width: 1680, height: 1002 };
		const { window, commands } = fakeWindow('chromium');
		await settings.resize(window, { width: 390, height: 844 });
		await settings.resize(window, { width: 844, height: 390 });
		await settings.resize(window, { width: 1280, height: 800 });
		// As high as the room allows: the rest of the tablet stays clipped.
		await settings.resize(window, { width: 820, height: 1180 });
		await settings.resize(window, undefined);
		assert.deepEqual(commands, [
			// Grown before the page lays out at the viewport; the page's real height in it read with
			// the height let go (0), then the viewport.
			'window 0,0 1280×936',
			'Emulation.setDeviceMetricsOverride 390×0',
			'Emulation.setDeviceMetricsOverride 390×844',
			'window 0,0 1280×800',
			'Emulation.setDeviceMetricsOverride 844×0',
			'Emulation.setDeviceMetricsOverride 844×390',
			'window 0,0 1304×892',
			'Emulation.setDeviceMetricsOverride 1280×0',
			'Emulation.setDeviceMetricsOverride 1280×800',
			'window 0,0 1280×1002',
			'Emulation.setDeviceMetricsOverride 820×0',
			'Emulation.setDeviceMetricsOverride 820×1180',
			'window 0,0 1280×800',
			'Emulation.clearDeviceMetricsOverride'
		]);
		assert.deepEqual(window.viewportOffset, { left: 12, top: 80 });
	});

	it('grows a Firefox window for a BiDi viewport, into the room where the screen starts', async () => {
		const settings = new BrowserSettings('firefox', 140, undefined, 1);
		settings.room = { x: 0, y: 25, width: 1920, height: 1050 };
		const { window, commands } = fakeWindow('firefox');
		await settings.resize(window, { width: 390, height: 844 });
		await settings.resize(window, undefined);
		assert.deepEqual(commands, [
			'window 0,25 1280×936',
			'viewport 390×844',
			'window 0,25 1280×800',
			'viewport none'
		]);
	});

	it('stays as it is headless, or before a start measured the screen', async () => {
		for (const [headless, room] of [
			[true, { x: 0, y: 0, width: 1920, height: 1080 }],
			[false, undefined]
		] as const) {
			const settings = new BrowserSettings('chromium', undefined, undefined, 1);
			settings.room = room;
			const { window, commands } = fakeWindow('chromium', { headless });
			await settings.resize(window, { width: 390, height: 844 });
			assert.deepEqual(commands, ['Emulation.setDeviceMetricsOverride 390×844']);
		}
	});
});

describe('a Firefox viewport', () => {
	/** A session whose page takes the size after some readings, and whose answer is `answer`. */
	const session = (answer: () => Promise<unknown>, sizes: [number, number, number][]) => {
		let reads = 0;
		return {
			browsingContextSetViewport: answer,
			executeScript: async () => [...sizes[Math.min(reads++, sizes.length - 1)], 0, 0, 0, 0, 0, 0],
			reads: () => reads
		};
	};
	const never = () => new Promise(() => {});
	const as = (s: object) => s as unknown as WebdriverIO.Browser;

	it('is there once the page measures it, though Firefox never answers', async () => {
		const s = session(never, [[1280, 715, 1.25], [390, 844, 1.25]]);
		await setViewport(as(s), 'page', { width: 390, height: 844 }, null);
		assert.ok(s.reads() >= 5, `${s.reads()} readings`);
		const scaled = session(never, [[390, 844, 1.25], [390, 844, 2]]);
		await setViewport(as(scaled), 'page', { width: 390, height: 844 }, 2);
		assert.equal(scaled.reads(), 2);
		// The same size with the window's own ratio again, whatever that is: held still for a second
		// from the last change, which is the fourth reading here.
		const back = session(never, [[390, 844, 2], [390, 844, 2], [390, 844, 2], [390, 844, 1.25]]);
		await setViewport(as(back), 'page', { width: 390, height: 844 }, null);
		assert.ok(back.reads() >= 7, `${back.reads()} readings`);
	});

	it('given back to the window is there once the size holds still', async () => {
		const s = session(never, [[390, 844, 1.25], [1280, 715, 1.25], [1280, 715, 1.25]]);
		await setViewport(as(s), 'page', null, null);
		assert.ok(s.reads() >= 5, `${s.reads()} readings`);
	});

	it('is taken at Firefox’s word where it answers, and its refusal passed on', async () => {
		const s = session(async () => ({}), [[1, 1, 1]]);
		await setViewport(as(s), 'page', { width: 390, height: 844 }, null);
		assert.equal(s.reads(), 0);
		await assert.rejects(setViewport(as(session(() => Promise.reject(Error('no such frame')), [])), 'page', null, null), /no such frame/);
	});
});

describe('a bar the browser puts up after the start', () => {
	it('is measured before a window is sized for a viewport, where the page shows the window', async () => {
		const settings = new BrowserSettings('chromium', undefined, undefined, 1);
		settings.room = { x: 0, y: 0, width: 1680, height: 1002 };
		const { window, commands, bars } = fakeWindow('chromium');
		// Opera's "Aiutaci a migliorare Opera…", 33 pixels, after the start measured 80.
		bars.top = 113;
		await settings.resize(window, { width: 390, height: 844 });
		assert.deepEqual(window.viewportOffset, { left: 12, top: 113 });
		assert.deepEqual(commands, [
			'window 0,0 1280×969',
			'Emulation.setDeviceMetricsOverride 390×0',
			'Emulation.setDeviceMetricsOverride 390×844'
		]);
	});

	it('is measured after the window is sized, when it came while a viewport was emulated', async () => {
		const settings = new BrowserSettings('chromium', undefined, undefined, 1);
		settings.room = { x: 0, y: 0, width: 1680, height: 1002 };
		const { window, commands, bars } = fakeWindow('chromium');
		await settings.resize(window, { width: 390, height: 844 });
		bars.top = 113;
		commands.length = 0;
		await settings.resize(window, { width: 390, height: 844, devicePixelRatio: 3 });
		assert.deepEqual(window.viewportOffset, { left: 12, top: 113 });
		assert.deepEqual(commands, [
			// The 936 window shows 811: grown by the bar, read again, then the viewport.
			'Emulation.setDeviceMetricsOverride 390×0',
			'window 0,0 1280×969',
			'Emulation.setDeviceMetricsOverride 390×0',
			'Emulation.setDeviceMetricsOverride 390×844'
		]);
	});

	// Chrome's first window on Linux: bars of 810 pixels were read, then of 20, where the 87 of the start were.
	it('is no bar where the page only answers before it has its window', async () => {
		const settings = new BrowserSettings('chromium', undefined, undefined, 1);
		settings.room = { x: 0, y: 0, width: 1920, height: 1200 };
		const { window, commands, notes } = fakeWindow('chromium', { late: [90, 1180] });
		await settings.resize(window, { width: 1280, height: 800 });
		assert.deepEqual(notes, []);
		assert.deepEqual(window.viewportOffset, { left: 12, top: 80 });
		assert.deepEqual(commands, [
			'window 0,0 1304×892',
			'Emulation.setDeviceMetricsOverride 1280×0',
			'Emulation.setDeviceMetricsOverride 1280×800'
		]);
	});

	// Chrome 142, CI run 53129632384: for longer than a bar holds still, 713 pixels of the window before (here 708).
	it('is no bar where a busy page keeps the height of the window before for a while', async () => {
		for (const [width, height, late] of [
			[1280, 800, 300],
			[390, 844, 708]
		]) {
			const settings = new BrowserSettings('chromium', undefined, undefined, 1);
			settings.room = { x: 0, y: 0, width: 1920, height: 1200 };
			const { window, commands, notes } = fakeWindow('chromium', { late: Array(9).fill(late) });
			await settings.resize(window, { width, height });
			assert.deepEqual(notes, [], `${width}×${height}`);
			assert.deepEqual(window.viewportOffset, { left: 12, top: 80 });
			assert.equal(commands.filter((c) => c.startsWith('window')).length, 1, `${width}×${height}`);
		}
	});

	// CI run 52150353281, "minimum font size 20px": a window for bars of 71, then 796 of 800 pixels shown.
	it('is waited for while it slides in by a few pixels a reading', async () => {
		const settings = new BrowserSettings('chromium', undefined, undefined, 1);
		settings.room = { x: 0, y: 0, width: 1920, height: 1200 };
		const { window, commands, bars } = fakeWindow('chromium', { slide: [67, 71, 75, 81, 88, 92, 93] });
		bars.left = 31;
		window.viewportOffset = { left: 31, top: 67 };
		await settings.resize(window, { width: 1280, height: 800 });
		assert.deepEqual(window.viewportOffset, { left: 31, top: 93 });
		assert.deepEqual(commands, [
			'window 0,0 1342×898',
			'Emulation.setDeviceMetricsOverride 1280×0',
			// Sized once, for the whole bar: 924 less 93 and 31 is 800.
			'window 0,0 1342×924',
			'Emulation.setDeviceMetricsOverride 1280×0',
			'Emulation.setDeviceMetricsOverride 1280×800'
		]);
	});

	it('is made room for once more where the bars take other pixels in the new size', async () => {
		const settings = new BrowserSettings('chromium', undefined, undefined, 1);
		settings.room = { x: 0, y: 0, width: 1680, height: 1002 };
		let strip = false;
		const { window, commands } = fakeWindow('chromium', { topIn: (height) => (!strip ? 80 : height < 950 ? 113 : 115) });
		await settings.resize(window, { width: 390, height: 844 });
		strip = true;
		await settings.resize(window, { width: 390, height: 844, devicePixelRatio: 3 });
		assert.deepEqual(window.viewportOffset, { left: 12, top: 115 });
		assert.deepEqual(
			commands.filter((c) => c.startsWith('window')),
			['window 0,0 1280×936', 'window 0,0 1280×969', 'window 0,0 1280×971']
		);
	});

	it('is an error naming the readings where they never hold still', async () => {
		const settings = new BrowserSettings('chromium', undefined, undefined, 1);
		settings.room = { x: 0, y: 0, width: 1920, height: 1200 };
		const { window } = fakeWindow('chromium', { late: Array.from({ length: 200 }, (_, n) => 90 + n) });
		await assert.rejects(
			settings.resize(window, { width: 1280, height: 800 }),
			/^Error: The browser's bars over the page never held still for 2500 ms in 3 s: 80 CSS pixels at the top when last measured, then 698, 697, 696, /
		);
	});

	it('is not waited for where the bars are as they were: each resize reads the page as often as before', async () => {
		const settings = new BrowserSettings('chromium', undefined, undefined, 1);
		settings.room = { x: 0, y: 0, width: 1920, height: 1200 };
		const { window, reads } = fakeWindow('chromium');
		await settings.resize(window, { width: 390, height: 844 });
		assert.equal(reads(), 2);
		await settings.resize(window, { width: 1280, height: 800 });
		assert.equal(reads(), 3);
	});

	it('is an error naming both heights where the window still shows less than the room would hold', async () => {
		const settings = new BrowserSettings('chromium', undefined, undefined, 1);
		settings.room = { x: 0, y: 0, width: 1680, height: 1002 };
		const { window, bars } = fakeWindow('chromium', { tallest: 936 });
		bars.top = 113;
		await assert.rejects(
			settings.resize(window, { width: 390, height: 844 }),
			/^Error: The page shows 811 of the 390×844 viewport's 844 CSS pixels of height in its 1280×936 window, below the browser's bars \(12 and 113\), though the screen's 1680×1002 besides the taskbar would hold it: asked 844, shown 811$/
		);
	});

	it('moves where input looks for the page: what a room too small leaves clipped names the new bars', async () => {
		const settings = new BrowserSettings('chromium', undefined, undefined, 1);
		settings.room = { x: 0, y: 0, width: 1680, height: 960 };
		const { window, bars } = fakeWindow('chromium');
		bars.top = 113;
		await settings.resize(window, { width: 390, height: 844 });
		assert.equal(
			await clipped({ ...window, settings } as never),
			"the 390×844 viewport is not all on the screen: its 1280×960 window, as large as the screen's 1680×960 besides the taskbar lets it be, shows 1256×835 of it below the browser's bars (12 and 113)"
		);
	});
});

describe("Opera's bar over its first page", () => {
	it('is waited for after the start, until it has come and holds still; the window is sized again', async () => {
		const settings = new BrowserSettings('chromium', undefined, undefined, 1);
		settings.room = { x: 0, y: 0, width: 1680, height: 1002 };
		// The third reading after the start finds the bar (it slides in a moment after the page).
		const { window, commands } = fakeWindow('chromium', { barAfter: { reads: 4, top: 113 } });
		await settings.resize(window, { width: 390, height: 844 });
		commands.length = 0;
		const started = Date.now();
		const bar = await settings.settleBars(window);
		assert.equal(bar.came, true);
		assert.deepEqual([bar.from, bar.to], [80, 113]);
		assert.ok(Date.now() - started < 1500, 'left once the bar held still, not at the limit');
		assert.deepEqual(window.viewportOffset, { left: 12, top: 113 });
		assert.deepEqual(commands, [
			'Emulation.setDeviceMetricsOverride 390×0',
			'window 0,0 1280×969',
			'Emulation.setDeviceMetricsOverride 390×0',
			'Emulation.setDeviceMetricsOverride 390×844'
		]);
	});

	it('takes a pixel or two between window sizes for no bar: not named, not waited for', async () => {
		const settings = new BrowserSettings('chromium', undefined, undefined, 1);
		settings.room = { x: 0, y: 0, width: 1680, height: 1002 };
		const { window, bars, notes } = fakeWindow('chromium', { barAfter: { reads: 2, top: 82 } });
		await settings.resize(window, { width: 390, height: 844 });
		const bar = await settings.settleBars(window, 400);
		assert.equal(bar.came, false);
		await settings.resize(window, { width: 844, height: 390 });
		assert.deepEqual(notes, []);
		assert.equal(bars.top, 82);
		assert.deepEqual(window.viewportOffset, { left: 12, top: 82 });
	});

	it('is given up after the limit when none comes, the viewport emulated again as it was', async () => {
		const settings = new BrowserSettings('chromium', undefined, undefined, 1);
		settings.room = { x: 0, y: 0, width: 1680, height: 1002 };
		const { window, commands } = fakeWindow('chromium');
		await settings.resize(window, { width: 390, height: 844 });
		commands.length = 0;
		const bar = await settings.settleBars(window, 400);
		assert.equal(bar.came, false);
		assert.ok(bar.ms >= 400);
		assert.deepEqual(window.viewportOffset, { left: 12, top: 80 });
		assert.deepEqual(commands.at(-1), 'Emulation.setDeviceMetricsOverride 390×844');
	});

	it('that comes later than the wait is named by the next resize, and by what a control not found says', async () => {
		const settings = new BrowserSettings('chromium', undefined, undefined, 1);
		settings.room = { x: 0, y: 0, width: 1680, height: 1002 };
		const { window, bars, notes } = fakeWindow('chromium');
		await settings.resize(window, { width: 390, height: 844 });
		bars.top = 113;
		const input = { ...window, settings, shownHeight: () => settings.shownHeight(window) };
		assert.equal(
			await clipped(input as never),
			"the 390×844 viewport is not all on the screen: a bar came over the page after its 1280×936 window was sized for it (the bars above the page 80 CSS pixels high then, 113 now), and the window shows 1256×811 of it"
		);
		await settings.resize(window, { width: 844, height: 390 });
		assert.deepEqual(notes, [
			"the browser's bars over the page are 12 and 113 CSS pixels at the side and top, 12 and 80 when last measured: a bar came or went since"
		]);
	});
});

describe('a viewport the screen cannot hold', () => {
	it('is named where a control must be found on the screen', async () => {
		const settings = new BrowserSettings('chromium', undefined, undefined, 1);
		settings.room = { x: 0, y: 0, width: 1280, height: 760 };
		const window = (viewport?: { width: number; height: number }) => ({
			viewport,
			settings,
			viewportOffset: { left: 12, top: 80 },
			on: async () =>
				({
					getWindowRect: async () => ({ x: 0, y: 0, width: 1280, height: 760 })
				}) as unknown as WebdriverIO.Browser
		});
		assert.equal(
			await clipped(window({ width: 390, height: 844 }) as never),
			"the 390×844 viewport is not all on the screen: its 1280×760 window, as large as the screen's 1280×760 besides the taskbar lets it be, shows 1256×668 of it below the browser's bars (12 and 80)"
		);
		assert.equal(await clipped(window({ width: 844, height: 390 }) as never), undefined);
		assert.equal(await clipped(window() as never), undefined);
	});
});

describe('text sizes', () => {
	it('are put into a page that runs, except in Vivaldi, which reads them at its start', async () => {
		for (const [browser, runs] of [['chrome', true], ['brave', true], ['vivaldi', false]] as const) {
			const settings = new BrowserSettings('chromium', 156, { fontSize: 24 }, 1, browser);
			const { window, commands } = fakeWindow('chromium');
			await settings.emulate(window);
			assert.equal(commands.includes('Page.setFontSizes'), runs, browser);
			for (const key of ['fontSize', 'textScale'] as const) assert.equal(settings.launchOnly.has(key), !runs, `${browser}, ${key}`);
			assert.ok(settings.launchOnly.has('minimumFontSize'));
		}
	});
});

describe('forced colours not applied', () => {
	it('is unsupported only where it is known not to apply: Chrome 91', () => {
		assert.ok(forcedColorsNotApplied(91) instanceof Unsupported);
		assert.ok(forcedColorsNotApplied(105) instanceof Unsupported);
	});

	it('fails on a Chromium that applies it, and on one of unknown version', () => {
		for (const major of [106, 109, 159, undefined]) {
			const error = forcedColorsNotApplied(major);
			assert.ok(!(error instanceof Unsupported), String(major));
			assert.match(error.message, /forced-colors: none/);
		}
	});
});

describe("Safari's window", () => {
	/** The page's size in a window asked for at 1280×800, where a scroll bar takes `bar`. */
	const pageAt = async (bar: number) => {
		let rect = { width: 1000, height: 700 };
		const session = {
			setWindowRect: async (_x: number | null, _y: number | null, width: number, height: number) => void (rect = { width, height }),
			// The browser's own bar takes 52 px of the height.
			executeScript: async (script: string) => (script.includes('scroll') ? bar : [rect.width, rect.height - 52, 1, 1920, 1080, 1920, 1040, 0, 0])
		} as unknown as WebdriverIO.Browser;
		const window = { engine: 'safari', on: async () => session, viewport: undefined };
		const settings = new BrowserSettings('safari', undefined, undefined, 1);
		await settings.measureMin(session);
		assert.equal(settings.bar, bar);
		await settings.resize(window as unknown as Parameters<BrowserSettings['resize']>[0], { width: 1280, height: 800 });
		assert.deepEqual(window.viewport, { width: 1280, height: 800 }, 'the size it goes by');
		return [rect.width, rect.height - 52];
	};

	it('is wider by a scroll bar that takes room, which its media queries leave out', async () => {
		assert.deepEqual(await pageAt(0), [1280, 800]);
		assert.deepEqual(await pageAt(17), [1297, 800]);
	});
});
