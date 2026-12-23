import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { clipped } from './input.ts';
import { Unsupported } from '../device.ts';
import { BrowserSettings, forcedColorsNotApplied } from './settings.ts';

/** A window of a browser as settings.ts drives it: every command it gets, in order. */
function fakeWindow(
	engine: 'chromium' | 'firefox',
	{ headless = false }: { headless?: boolean } = {}
) {
	const commands: string[] = [];
	let rect = { x: 0, y: 0, width: 1280, height: 800 };
	const session = {
		isBidi: engine === 'firefox',
		getWindowRect: async () => ({ ...rect }),
		setWindowRect: async (x: number, y: number, width: number, height: number) => {
			commands.push(`window ${x},${y} ${width}×${height}`);
			rect = { x, y, width, height };
		},
		browsingContextSetViewport: async (p: { viewport: { width: number; height: number } | null }) => {
			commands.push(`viewport ${p.viewport ? `${p.viewport.width}×${p.viewport.height}` : 'none'}`);
		}
	};
	const window = {
		engine,
		handle: 'page',
		usual: { width: 1280, height: 800 },
		headless,
		viewportOffset: { left: 12, top: 80 },
		live: () => session as unknown as WebdriverIO.Browser,
		on: async () => session as unknown as WebdriverIO.Browser,
		cdp: async <T>(command: string, params?: { width?: number; height?: number }) => {
			commands.push(params?.width ? `${command} ${params.width}×${params.height}` : command);
			return undefined as T;
		}
	};
	return { window, commands };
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
			// Grown before the page lays out at the viewport.
			'window 0,0 1280×936',
			'Emulation.setDeviceMetricsOverride 390×844',
			'window 0,0 1280×800',
			'Emulation.setDeviceMetricsOverride 844×390',
			'window 0,0 1304×892',
			'Emulation.setDeviceMetricsOverride 1280×800',
			'window 0,0 1280×1002',
			'Emulation.setDeviceMetricsOverride 820×1180',
			'window 0,0 1280×800',
			'Emulation.clearDeviceMetricsOverride'
		]);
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
