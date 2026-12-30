// The window modes of iPads before iPadOS 26, against an iPad that can fail at any step: what the suite
// then believes must be what stands there, or the next scenarios run in a window nobody asked for.
import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WindowMode } from '../device.ts';
import { closeSide, setWindow } from './windows.ts';

type Step = `menu's ${WindowMode}` | `menu's ${WindowMode} does nothing` | 'turn' | 'activate';

/** An iPad with one window: what stands on it, what was done to it, and the steps that fail once each. */
function ipad(side: boolean) {
	const real = { side, window: 'full' as WindowMode, stage: false, done: [] as string[] };
	const failing = new Set<Step>();
	const fails = (step: Step) => failing.delete(step);
	const screen = () => (real.side ? { width: 1180, height: 820 } : { width: 820, height: 1180 });
	const core = {
		sim: { version: '17.5' },
		target: { device: 'iPad Air (5th generation)' },
		state: { window: 'full' as WindowMode, orientation: side ? 'landscape' : 'portrait' },
		mappings: new Map()
	};
	const hands = {
		appWindow: async () => {
			const { width, height } = screen();
			if (real.stage) return { x: 60, y: 60, width: width - 120, height: height - 120 };
			if (real.window === 'full') return { x: 0, y: 0, width, height };
			if (real.window === 'slide-over') return { x: 0, y: 20, width: 320, height: height - 40 };
			return { x: 0, y: 0, width: width * (real.window === 'split-half' ? 0.49 : 0.32), height };
		},
		multitask: async (_: unknown, mode: WindowMode) => {
			assert.equal(real.side, false, 'the menu is only touched on an upright iPad');
			if (fails(`menu's ${mode}`)) throw new Error(`no ${mode} in the menu`);
			if (!fails(`menu's ${mode} does nothing`)) real.window = mode;
		},
		divide: async () => {}
	};
	const d = {
		core,
		toWeb: async () => {},
		screenPoints: async () => ({ screen: screen() }),
		turn: async (to: 'portrait' | 'landscape') => {
			core.state.orientation = to;
			if (fails('turn')) throw new Error(`not turned ${to}`);
			real.side = to === 'landscape';
		},
		sim: () => ({ spawnProcess: async (args: string[]) => void real.done.push(args.at(-1)!) }),
		native: {
			bundle: 'com.apple.mobilesafari',
			browser: {
				execute: async () => {
					if (fails('activate')) throw new Error('not brought forward');
					real.stage = real.done.at(-1) === 'YES';
				}
			}
		}
	};
	const set = (mode: WindowMode, ...steps: Step[]) => {
		for (const step of steps) failing.add(step);
		return setWindow(d as unknown as Parameters<typeof setWindow>[0], mode, hands as unknown as Parameters<typeof setWindow>[2]);
	};
	/** The way back to the whole screen that the next reset takes, only where the suite believes in another window. */
	const reset = async () => {
		if (core.state.window !== 'full') await set('full');
		assert.deepEqual({ window: real.window, stage: real.stage, side: real.side }, { window: 'full', stage: false, side });
	};
	return { real, core, set, reset };
}

test('window modes before iPadOS 26', { concurrency: true }, async (t) => {
	const cases: Promise<void>[] = [];
	const it = (name: string, run: () => Promise<void>) => void cases.push(t.test(name, run));
	for (const side of [false, true])
		for (const mode of ['split-half', 'split-third', 'slide-over', 'stage-manager'] as const)
			it(`${mode} and back, ${side ? 'on its side' : 'upright'}`, async () => {
				const { real, set, reset } = ipad(side);
				await set(mode);
				assert.equal(real.stage ? 'stage-manager' : real.window, mode);
				assert.equal(real.side, side);
				await reset();
			});
	it('"Full Screen" pressed and the window still half', async () => {
		const { core, set, reset } = ipad(false);
		await set('split-half');
		await assert.rejects(set('full', "menu's full does nothing"), /not full/);
		assert.equal(core.state.window, 'split-half');
		await reset();
	});
	it('not turned upright on the way back', async () => {
		const { core, set, reset } = ipad(true);
		await set('split-half');
		await assert.rejects(set('full', 'turn'), /not turned portrait/);
		assert.deepEqual(core.state, { window: 'split-half', orientation: 'landscape' });
		await reset();
	});
	it('Stage Manager set, the browser not brought forward and its window still whole', async () => {
		const { real, core, set, reset } = ipad(false);
		await assert.rejects(set('stage-manager', 'activate'), /not brought forward/);
		assert.equal(core.state.window, 'stage-manager');
		await reset();
		assert.equal(real.done.at(-1), 'NO');
	});
	it('from a half to Stage Manager, the menu without its item', async () => {
		const { real, core, set, reset } = ipad(false);
		await set('split-half');
		await assert.rejects(set('stage-manager', "menu's full"), /no full in the menu/);
		assert.equal(core.state.window, 'split-half');
		assert.deepEqual(real.done, []);
		await reset();
	});
	it('from a half to Slide Over, the second menu without its item', async () => {
		const { core, set, reset } = ipad(false);
		await set('split-half');
		await assert.rejects(set('slide-over', "menu's slide-over"), /no slide-over in the menu/);
		assert.equal(core.state.window, 'full');
		await reset();
	});
	await Promise.all(cases);
});

test("Safari's own sidebar beside the page", async (t) => {
	/** What Safari says of its window and its page, before and after its sidebar is shut. */
	const safari = (outer: number, inner: number, { percent = 100, browser = 'safari', follows = 0 } = {}) => {
		const said = { outer, inner, shut: 0, reads: 0 };
		const core = { target: { browser }, state: { zoom: { percent } }, mappings: new Map([['page', 1]]), context: 'WEBVIEW' as string | undefined };
		const d = { core, native: {}, toWeb: async () => void (core.context = 'WEBVIEW'), script: async (_: string, __: boolean, zoom: number) => said.outer - (said.shut && said.reads++ >= follows ? (said.outer * 100) / percent : said.inner) * zoom };
		const shutSidebar = async () => void said.shut++;
		return { said, core, run: () => closeSide(d as unknown as Parameters<typeof closeSide>[0], { shutSidebar }) };
	};
	const log = t.mock.method(console, 'log', () => {});
	for (const [outer, inner, percent] of [[1180, 840, 100], [562, 552, 100], [1180, 672, 125]] as const) {
		const { said, core, run } = safari(outer, inner, { percent });
		await run();
		assert.equal(said.shut, 1);
		assert.equal(core.mappings.size, 0);
		await run();
		assert.equal(said.shut, 1);
	}
	assert.equal(log.mock.callCount(), 3);
	// Its page follows a moment later: what is told is what it came to.
	const late = safari(1180, 840, { follows: 2 });
	await late.run();
	assert.equal(late.said.shut, 1);
	assert.match(String(log.mock.calls.at(-1)?.arguments[0]), /took 340 points .* 0 are taken now$/);
	// Nothing beside it: as wide as its window, both of them late, laid out wider, at a page zoom.
	for (const [outer, inner, percent] of [[1180, 1180, 100], [1142, 1143, 100], [562, 562, 100], [562, 700, 100], [1180, 944, 125], [1180, 2360, 50]] as const) {
		const { said, run } = safari(outer, inner, { percent });
		await run();
		assert.equal(said.shut, 0);
	}
	const firefox = safari(1180, 840, { browser: 'firefox' });
	await firefox.run();
	assert.equal(firefox.said.shut, 0);
});

test("iPadOS 26: a sidebar left open is shut as the browser's window changes its mode", async (t) => {
	t.mock.method(console, 'log', () => {});
	const screen = { width: 1180, height: 820 };
	const done: string[] = [];
	let open = true;
	const core = {
		sim: { version: '26.0' },
		target: { device: 'iPad (A16)', browser: 'safari' },
		state: { window: 'ipados-windows' as WindowMode, orientation: 'landscape', zoom: { percent: 100 } },
		mappings: new Map()
	};
	const driver = { execute: async () => 4 };
	const d = { core, driver, native: {}, toWeb: async () => {}, screenPoints: async () => ({ screen }), script: async () => (open ? 340 : 0) };
	const hands = {
		appWindow: async () => ({ x: 0, y: 0, ...screen }),
		multitask: async () => void done.push('menu'),
		divide: async () => {},
		settings: async (_: unknown, __: string, [name]: string[]) => void done.push(name!),
		shutSidebar: async () => {
			open = false;
			done.push('sidebar');
		}
	};
	await setWindow(d as unknown as Parameters<typeof setWindow>[0], 'full', hands as unknown as Parameters<typeof setWindow>[2]);
	assert.equal(core.state.window, 'full');
	assert.deepEqual(done, ['Full-Screen Apps', 'sidebar']);
});

test('iPadOS 26: a browser the system ended as its windows changed is started again, on the blank page', async (t) => {
	const log = t.mock.method(console, 'log', () => {});
	const screen = { width: 820, height: 1180 };
	const done: string[] = [];
	let runs = false;
	const core = {
		sim: { version: '26.5' },
		target: { device: 'iPad Air 11-inch (M3)', browser: 'safari' },
		blank: 'http://127.0.0.1:4000/__ci/blank',
		state: { window: 'ipados-windows' as WindowMode, orientation: 'portrait', zoom: { percent: 100 } },
		mappings: new Map()
	};
	const d = {
		core,
		driver: { execute: async (_: string, { bundleId }: { bundleId: string }) => (assert.equal(bundleId, 'com.apple.mobilesafari'), runs ? 4 : 1) },
		native: { bundle: 'com.apple.mobilesafari' },
		reopenNow: async (url: string) => {
			runs = true;
			done.push(url);
		},
		toWeb: async () => {},
		screenPoints: async () => ({ screen }),
		script: async () => 0
	};
	const hands = {
		appWindow: async () => {
			if (!runs) throw Error("The browser's window is not in the accessibility tree");
			return { x: 0, y: 0, ...screen };
		},
		settings: async () => {}
	};
	const set = (mode: WindowMode) => setWindow(d as unknown as Parameters<typeof setWindow>[0], mode, hands as unknown as Parameters<typeof setWindow>[2]);
	await set('full');
	assert.equal(core.state.window, 'full');
	assert.deepEqual(done, [core.blank]);
	assert.match(String(log.mock.calls[0]?.arguments[0]), /^::warning title=Browser ended::The browser was gone as its windows became full/);
	// One that runs is left alone.
	core.state.window = 'ipados-windows';
	await set('full');
	assert.equal(done.length, 1);
});
