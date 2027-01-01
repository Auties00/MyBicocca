import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { PNG } from 'pngjs';
import { MARKERS } from '../../page/contract.ts';
import { NotPressable } from '../device.ts';
import { locate, press, swipe } from './input.ts';
import { BrowserSettings } from './settings.ts';

/** A 1280×960 still of the window with the control's three markers centred at (x, y), 10×6 each. */
function still(x: number, y: number) {
	const png = new PNG({ width: 1280, height: 960 });
	png.data.fill(245);
	MARKERS.forEach((hex, i) => {
		const [r, g, b] = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
		for (let py = y + (i - 1) * 20 - 3; py < y + (i - 1) * 20 + 3; py++)
			for (let px = x - 5; px < x + 5; px++) png.data.set([r, g, b, 255], 4 * (py * 1280 + px));
	});
	return PNG.sync.write(png);
}

/** A window whose page really starts 57 at the left (a sidebar there only) and 119 at the top. */
function window(bars = { left: 31, top: 88 }) {
	const actions: unknown[] = [];
	const settings = new BrowserSettings('chromium', undefined, undefined, 1);
	const w = {
		engine: 'chromium' as const,
		headless: false,
		scale: 1,
		isWindowOfOwner: false,
		handle: 'page',
		viewport: { width: 390, height: 844 },
		settings,
		viewportOffset: bars,
		on: async () =>
			({ performActions: async (a: unknown[]) => actions.push(...a), releaseActions: async () => {} }) as never,
		callPage: async (name: string) =>
			name === 'seek'
				? 'found'
				: name === 'target'
					? { rect: { x: 100, y: 300, width: 40, height: 40 }, viewport: { devicePixelRatio: 1 } }
					: name === 'sinceScroll'
						? null
						: undefined,
		snapshotWindows: async () => {},
		screenshot: async () => still(57 + 120, 119 + 320)
	};
	return { w, actions };
}

const moves = (actions: unknown[]) =>
	(actions[0] as { actions: { type: string; x?: number; y?: number }[] }).actions
		.filter((a) => a.type === 'pointerMove')
		.map((a) => [a.x, a.y]);

/** As on GitHub's runners, the only place the real screen may be pictured (film.ts). */
function onGitHub() {
	const kept = { actions: process.env.GITHUB_ACTIONS, runner: process.env.RUNNER_ENVIRONMENT };
	before(() => {
		process.env.GITHUB_ACTIONS = 'true';
		process.env.RUNNER_ENVIRONMENT = 'github-hosted';
	});
	after(() => {
		for (const [name, value] of [
			['GITHUB_ACTIONS', kept.actions],
			['RUNNER_ENVIRONMENT', kept.runner]
		] as const)
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
	});
}

describe('a control on a window off GitHub', () => {
	it('is taken at its centre, as headless, with no picture of the screen', async () => {
		const kept = { actions: process.env.GITHUB_ACTIONS, runner: process.env.RUNNER_ENVIRONMENT };
		delete process.env.GITHUB_ACTIONS;
		try {
			const { w } = window();
			let pictured = false;
			w.screenshot = async () => ((pictured = true), still(0, 0));
			// The centre the bars formula gives: 31 + 120 and 88 + 320.
			assert.deepEqual(await locate(w as never, { css: 'button' }), { x: 151, y: 408 });
			assert.equal(pictured, false, 'the screen was not pictured');
		} finally {
			if (kept.actions !== undefined) process.env.GITHUB_ACTIONS = kept.actions;
			if (kept.runner !== undefined) process.env.RUNNER_ENVIRONMENT = kept.runner;
		}
	});
});

describe('a swipe in screen pixels on a window', () => {
	onGitHub();
	it('is refused until a control found by its markers told where the page is', async () => {
		const { w } = window();
		await assert.rejects(swipe(w as never, { x: 300, y: 700 }, { x: 300, y: 400 }, 300), /only a control found by its markers tells exactly/);
	});

	it('goes where the page is, not where the bars formula puts it beside a side panel', async () => {
		const { w, actions } = window();
		// The formula says 31 and 88; the markers are found 26 and 31 pixels further.
		assert.deepEqual(await locate(w as never, { css: 'button' }), { x: 177, y: 439 });
		await swipe(w as never, { x: 257, y: 819 }, { x: 257, y: 519 }, 300);
		assert.deepEqual(moves(actions), [
			[200, 700],
			[200, 400]
		]);
	});

	it('is refused again once the bars were measured again (the window sized for another viewport)', async () => {
		const { w } = window();
		await locate(w as never, { css: 'button' });
		w.viewportOffset = { left: 31, top: 121 };
		await assert.rejects(swipe(w as never, { x: 300, y: 700 }, { x: 300, y: 400 }, 300), /none was/);
	});
});

describe('a press that safaridriver answers with "unknown error"', () => {
	/** A press in Safari, in the page's own window or in a tab it opened, and what is there afterwards. */
	const pressed = async (tab: boolean, after: { handles: string[]; url?: string; releaseFails?: boolean }) => {
		const { w } = window();
		let done = false;
		let released = 0;
		const session = {
			getUrl: async () => {
				if (!done) return 'http://127.0.0.1/a';
				if (after.url === undefined) throw Error('WebDriverError: no such window');
				return after.url;
			},
			getWindowHandles: async () => after.handles,
			performActions: async () => {
				done = true;
				throw Error('WebDriverError: unknown error when running "/actions" with method "POST"');
			},
			releaseActions: async () => {
				released++;
				if (after.releaseFails) throw Error('WebDriverError: unknown error when running "/actions" with method "DELETE"');
			}
		};
		await press({ ...w, engine: 'safari', headless: true, isWindowOfOwner: tab, handle: tab ? 'tab' : 'page', on: async () => session as never }, { css: 'button' });
		return released;
	};

	it('is done where it closed the tab the page opened, with nothing left to release there', async () => {
		assert.equal(await pressed(true, { handles: ['page'] }), 0);
	});

	it('is done where it took the page or the tab elsewhere, and releases nothing in the tab', async () => {
		assert.equal(await pressed(true, { handles: ['page', 'tab'], url: 'http://127.0.0.1/b' }), 0);
		assert.equal(await pressed(false, { handles: ['page'], url: 'http://127.0.0.1/b' }), 1);
	});

	it('fails where the release in the page itself does', async () => {
		await assert.rejects(pressed(false, { handles: ['page'], url: 'http://127.0.0.1/b', releaseFails: true }), /DELETE/);
	});

	it('fails where the page stayed, where its own window is gone, and where no window is left', { timeout: 60_000 }, async () => {
		await assert.rejects(pressed(true, { handles: ['page', 'tab'], url: 'http://127.0.0.1/a' }), /unknown error/);
		await assert.rejects(pressed(false, { handles: ['tab'] }), /unknown error/);
		await assert.rejects(pressed(true, { handles: [] }), /unknown error/);
	});
});

describe('a press that closes the tab the page opened, under Firefox 140’s driver', () => {
	it('is done where that tab alone is gone, and fails where it is still listed, was the page itself, or Firefox is gone', async () => {
		const lost = async (tab: boolean, listed: () => Promise<string[]>) => {
			let released = 0;
			const session = {
				getWindowHandles: listed,
				performActions: async () => {
					throw Error('WebDriverError: BrowsingContext does no longer exist when running "actions" with method "POST"');
				},
				releaseActions: async () => void released++
			};
			await press({ ...window().w, engine: 'firefox', headless: true, isWindowOfOwner: tab, handle: tab ? 'tab' : 'page', on: async () => session as never }, { css: 'button' });
			return released;
		};
		assert.equal(await lost(true, async () => ['page']), 0);
		await assert.rejects(lost(true, async () => ['page', 'tab']), /no longer exist/);
		await assert.rejects(lost(true, async () => []), /no longer exist/);
		await assert.rejects(lost(false, async () => ['other']), /no longer exist/);
		await assert.rejects(lost(true, () => Promise.reject(Error('Failed to decode response from marionette'))), /no longer exist/);
	});
});

describe('a control that the screen does not show', () => {
	onGitHub();
	const covered = () => {
		const { w } = window();
		const png = new PNG({ width: 1280, height: 960 });
		png.data.fill(245);
		w.screenshot = async () => PNG.sync.write(png);
		return w as typeof w & { overIt?(): Promise<string[]> };
	};

	it('is looked for again with the mouse in the corner when something lies over a part of it, and refused if it stays', async (t) => {
		const said = t.mock.method(console, 'log', () => {});
		const { w: plain, actions } = window();
		const w = plain as typeof plain & { overIt?(): Promise<string[]> };
		// The lowest marker under a link's address, which goes with the mouse.
		const png = PNG.sync.read(still(57 + 120, 119 + 320));
		png.data.fill(245, 4 * 1280 * (119 + 320 + 16));
		const part = PNG.sync.write(png);
		const { screenshot } = w;
		w.screenshot = async () => (actions.length ? screenshot() : part);
		assert.deepEqual(await locate(w as never, { css: 'button' }), { x: 57 + 120, y: 119 + 320 });
		assert.deepEqual(moves(actions), [[1, 1]]);
		assert.match(String(said.mock.calls[0].arguments[0]), /^::warning title=Mouse moved away::button was covered \(\{"kind":"covered","seen":2\}\), and drawn whole \d+ ms after/);
		w.screenshot = async () => part;
		w.overIt = async () => ['a window'];
		await assert.rejects(locate(w as never, { css: 'button' }), /over the browser lies a window: \{"kind":"covered","seen":2\}/);
		w.on = async () => ({ performActions: () => Promise.reject(Error('unknown error')) }) as never;
		await assert.rejects(locate(w as never, { css: 'button' }), /over the browser lies a window: \{"kind":"covered","seen":2\}/);
		assert.equal(said.mock.callCount(), 1);
	});

	it('is looked for again when the screen does not show it yet, which is said', async (t) => {
		const said = t.mock.method(console, 'log', () => {});
		const w = covered();
		const [late, { screenshot }] = [w.screenshot, window().w];
		let looks = 0;
		w.screenshot = async () => (++looks > 2 ? screenshot() : late());
		assert.deepEqual(await locate(w as never, { css: 'button' }), { x: 57 + 120, y: 119 + 320 });
		assert.equal(looks, 3);
		assert.match(String(said.mock.calls[0].arguments[0]), /^::warning title=Drawn late::button was not on the screen at the first look, and was \d+ ms later/);
	});

	it('says as a class why no press can be made, in the words the reports know', async () => {
		const answers = (by: Record<string, unknown>) => {
			const { w, actions } = window();
			const call = w.callPage;
			w.callPage = async (name: string) => (name in by ? by[name] : call(name)) as never;
			return { w, actions };
		};
		for (const [by, message, why, unseen] of [
			[{ seek: 'missing', unseen: 'opacity 0 on dialog' }, 'button "OK" (opacity 0 on dialog): missing', 'missing', 'opacity 0 on dialog'],
			[{ seek: 'missing', unseen: '' }, 'button "OK": missing', 'missing', ''],
			[{ seek: 'busy' }, 'button "OK": busy', 'busy', ''],
			[{ target: null }, 'button "OK": found, then no longer marked', 'gone', '']
		] as const) {
			const { w, actions } = answers(by);
			await assert.rejects(press(w as never, { css: 'button', text: 'OK' }), (error: unknown) => {
				assert.ok(error instanceof NotPressable, String(error));
				assert.deepEqual([error.message, error.why, error.unseen], [message, why, unseen]);
				return true;
			});
			assert.deepEqual(actions, [], 'no finger was down');
		}
	});

	it('is refused, with the window of another program that lies over the browser', async () => {
		const w = covered();
		w.overIt = async () => ['Setup "Choose privacy settings" (B, 2560×1600 at 0,0)'];
		await assert.rejects(locate(w as never, { css: 'button' }), /not drawn where it can be pressed: over the browser lies Setup "Choose privacy settings".*"kind":"missing"/);
	});

	it('is refused as well when no window lies over it, or none can be listed', async () => {
		const w = covered();
		w.on = async () => ({ getWindowRect: async () => ({ x: 0, y: 0, width: 1280, height: 1000 }) }) as never;
		await assert.rejects(locate(w as never, { css: 'button' }), /not drawn where it can be pressed: \{"kind":"missing"/);
		w.overIt = async () => Promise.reject(Error('no list'));
		await assert.rejects(locate(w as never, { css: 'button' }), /not drawn where it can be pressed: \{"kind":"missing"/);
	});
});
