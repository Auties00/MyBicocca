// The window modes of iPads before iPadOS 26, against an iPad that can fail at any step: what the suite
// then believes must be what stands there, or the next scenarios run in a window nobody asked for.
import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DeviceInfo, WindowMode } from '../device.ts';
import { internals } from './device.ts';
import type { IosTarget } from './versions.ts';
import { closeSide, resize, setWindow, windowsBetween } from './windows.ts';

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
		windowChanges: 0,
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
		windowCorner: async () => !done.length,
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
	let corner = true;
	const core = {
		sim: { version: '26.5' },
		target: { device: 'iPad Air 11-inch (M3)', browser: 'safari' },
		blank: 'http://127.0.0.1:4000/__ci/blank',
		windowChanges: 0,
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
		settings: async () => void (corner = false),
		windowCorner: async () => corner
	};
	const set = (mode: WindowMode) => setWindow(d as unknown as Parameters<typeof setWindow>[0], mode, hands as unknown as Parameters<typeof setWindow>[2]);
	await set('full');
	assert.equal(core.state.window, 'full');
	assert.deepEqual(done, [core.blank]);
	assert.match(String(log.mock.calls[1]?.arguments[0]), /^::warning title=Browser ended::The browser was gone as its windows became full/);
	// One that runs is left alone.
	core.state.window = 'ipados-windows';
	corner = true;
	await set('full');
	assert.equal(done.length, 1);
});

/** An iPad on iPadOS 27 as it stands (`real`), whatever the suite believes, with the device the suite drives it by. */
function windowed(believed: WindowMode, mode: WindowMode, { keys = false, stuck = false, browser = 'safari' } = {}) {
	const screen = { width: 1032, height: 1376 };
	const real = { mode, keys, stuck, width: 700, height: 900, done: [] as string[] };
	const target = { kind: 'ios', id: 'x', browser, version: '27.0', family: 'tablet', device: 'iPad Pro 13-inch (M5)', screen: { text: 1, dark: false, turned: false } } as unknown as IosTarget;
	const core = new internals.Core(target, target.screen, { udid: 'UDID', version: '27.0', wda: '/wda' }, 'http://127.0.0.1:4000/__ci/blank', '/tmp/results');
	core.state.window = believed;
	core.browser = {
		sessionId: 'S',
		execute: async () => 4,
		switchAppiumContext: async () => {},
		updateSettings: async () => {},
		isElementDisplayed: async () => true,
		findElements: async (_: string, what: string) => (what.includes('resize-grabber') && real.mode !== 'full' && !real.keys ? [{ ELEMENT: 'corner' }] : [])
	} as unknown as WebdriverIO.Browser;
	const device = new internals.IosDevice(core, { platform: 'ios' } as DeviceInfo, () => true, core.bundle);
	Object.assign(device, {
		toWeb: async () => {},
		script: async () => 0,
		readOrientation: async () => 'portrait',
		keyboardShown: async () => real.keys,
		hideKeyboard: async () => void (real.keys = false),
		screenPoints: async () => ({ screen }),
		viewport: async () => ({ innerWidth: real.width, innerHeight: real.height, devicePixelRatio: 2, visual: { width: real.width } }),
		navigate: async (_: string, __: unknown, url: string) => void real.done.push(`opened ${url} (${real.mode})`),
		calibrate: async () => {}
	});
	const card = () => ({ x: 0, y: 0, width: real.width, height: real.height });
	const hands = {
		windowCorner: async () => real.mode !== 'full' && !real.keys,
		appWindow: async () => (real.mode === 'full' ? { x: 0, y: 0, ...screen } : card()),
		settings: async (_: unknown, __: string, [name]: string[]) => {
			real.done.push(name!);
			if (!real.stuck) real.mode = name === 'Windowed Apps' ? 'ipados-windows' : name === 'Stage Manager' ? 'stage-manager' : 'full';
		},
		windowCard: async () => card(),
		moveWindow: async () => card(),
		resizeWindow: async (_: unknown, dx: number, dy: number) => {
			real.done.push('the corner dragged');
			real.width += dx;
			real.height += dy;
			return card();
		},
		multitask: async () => assert.fail('no menu from iPadOS 26 on'),
		divide: async () => {},
		shutSidebar: async () => {}
	} as unknown as NonNullable<Parameters<typeof resize>[4]>;
	return { real, core, device, hands };
}

test('iPadOS 26 and later: the windows are read from the iPad, not remembered', async (t) => {
	t.mock.method(console, 'log', () => {});
	// Believed in windows, on the whole screen: a size asked for turns them on first.
	const lost = windowed('ipados-windows', 'full');
	await resize(lost.device, 600, 800, undefined, lost.hands);
	assert.equal(lost.real.done[0], 'Windowed Apps');
	assert.deepEqual([lost.real.width, lost.real.height], [600, 800]);
	// Believed whole, in windows: kept for the next scenario, or put back for the whole screen.
	const found = windowed('full', 'ipados-windows');
	assert.equal(await windowsBetween(found.device, found.hands), true);
	assert.equal(found.core.state.window, 'ipados-windows');
	await setWindow(found.device, 'full', found.hands);
	assert.equal(found.real.mode, 'full');
	// The keyboard covers the corner: put away, not taken for the whole screen.
	const covered = windowed('ipados-windows', 'ipados-windows', { keys: true });
	assert.equal(await windowsBetween(covered.device, covered.hands), true);
	assert.deepEqual(covered.real.done, []);
	// Whole and believed so: nothing is done.
	const whole = windowed('full', 'full');
	assert.equal(await windowsBetween(whole.device, whole.hands), false);
	assert.deepEqual(whole.real.done, []);
});

test('iPadOS 26 and later: windows stay only where nothing else is to be put back, and Stage Manager never', async (t) => {
	t.mock.method(console, 'log', () => {});
	for (const [what, change] of [
		['the scheme', { colorScheme: 'dark' }],
		['the motion', { reducedMotion: true }],
		['the time zone', { timeZone: 'Asia/Tokyo' }],
		['the desktop site', { desktopSite: { on: false } }],
		['the orientation', { orientation: 'landscape' }]
	] as const) {
		const { real, core, device, hands } = windowed('ipados-windows', 'ipados-windows');
		Object.assign(core.state, change);
		assert.equal(await windowsBetween(device, hands), false, what);
		assert.equal(real.mode, 'full', what);
	}
	for (const change of [{ zoom: { percent: 200 } }, { textScale: 1.3 }]) {
		const { real, core, device, hands } = windowed('ipados-windows', 'ipados-windows');
		Object.assign(core.state, change);
		assert.equal(await windowsBetween(device, hands), true, JSON.stringify(change));
		assert.deepEqual(real.done, []);
	}
	const stage = windowed('stage-manager', 'stage-manager');
	assert.equal(await windowsBetween(stage.device, stage.hands), false);
	assert.equal(stage.real.mode, 'full');
});

test('each scenario that sizes the window gives it its own size, the windows turned on once for all of them, and the log counts', async (t) => {
	const log = t.mock.method(console, 'log', () => {});
	const { real, core, device, hands } = windowed('full', 'full');
	for (const [width, height] of [[600, 800], [700, 900], [700, 900]] as const) {
		core.windowsRead = false;
		core.windowsKept = await windowsBetween(device, hands);
		await resize(device, width, height, undefined, hands);
		assert.deepEqual([real.width, real.height], [width, height]);
		assert.equal(core.windowsKept, false);
	}
	assert.equal(real.done.filter((d) => d === 'Windowed Apps').length, 1);
	await setWindow(device, 'full', hands);
	assert.equal(core.windowChanges, 2);
	const said = log.mock.calls.map((c) => String(c.arguments[0])).filter((line) => line.includes('change '));
	assert.deepEqual(said, ["The iPad's windows, change 1 of this job: full to ipados-windows", "The iPad's windows, change 2 of this job: ipados-windows to full"]);
});

test('a scenario that asks for no window has the whole screen, proven, before its page opens', async (t) => {
	t.mock.method(console, 'log', () => {});
	const { real, core, device, hands } = windowed('ipados-windows', 'ipados-windows');
	// The device's own way, by the stand-in's touches.
	Object.assign(device, { wholeScreen: async () => {
		await setWindow(device, 'full', hands);
		await device.open(core.blank);
	} });
	core.windowsKept = true;
	await device.open('http://127.0.0.1:4000/services');
	assert.deepEqual(real.done, ['Full-Screen Apps', `opened ${core.blank} (full)`, 'opened http://127.0.0.1:4000/services (full)']);
	// Not whole after all: nothing opens.
	const stuck = windowed('ipados-windows', 'ipados-windows', { stuck: true });
	Object.assign(stuck.device, { wholeScreen: () => setWindow(stuck.device, 'full', stuck.hands) });
	stuck.core.windowsKept = true;
	await assert.rejects(stuck.device.open('http://127.0.0.1:4000/services'), /not full/);
	assert.deepEqual(stuck.real.done, ['Full-Screen Apps']);
	assert.equal(stuck.core.state.window, 'ipados-windows');
	// As large as the screen, and still a window.
	const large = windowed('ipados-windows', 'ipados-windows', { stuck: true });
	Object.assign(large.real, { width: 1032, height: 1376 });
	await assert.rejects(setWindow(large.device, 'full', large.hands), /still has its corner/);
});

test('no corner seen where windows were left does not pass for the whole screen: Settings is asked', async (t) => {
	const log = t.mock.method(console, 'log', () => {});
	const { real, core, device, hands } = windowed('ipados-windows', 'full');
	await setWindow(device, 'full', hands);
	assert.deepEqual(real.done, ['Full-Screen Apps']);
	assert.equal(core.state.window, 'full');
	assert.match(String(log.mock.calls[0]?.arguments[0]), /change 1 of this job: full to full$/);
});

test('windows do not stay on an iPad left turned against its configuration', async (t) => {
	t.mock.method(console, 'log', () => {});
	const { real, device, hands } = windowed('ipados-windows', 'ipados-windows');
	Object.assign(device, { readOrientation: async () => 'landscape' });
	assert.equal(await windowsBetween(device, hands), false);
	assert.equal(real.mode, 'full');
});

test('the reset between two scenarios looks at the windows, leaves them kept, and has them read again for the next size', async (t) => {
	t.mock.method(console, 'log', () => {});
	const { real, core, device, hands } = windowed('ipados-windows', 'ipados-windows');
	Object.assign(device, { sees: async () => ({ dark: false, reducedMotion: false, bodyText: 17 }), contexts: async () => [] });
	// The text size a scenario left is put back in the window.
	const sizes: string[] = [];
	Object.assign(device, { sim: () => ({ setContentSize: async (size: string) => void sizes.push(size) }) });
	core.state.textScale = 2;
	core.clear = true;
	core.windowsRead = true;
	await device.reset();
	assert.equal(sizes.length, 1);
	assert.equal(core.state.textScale, 1);
	assert.equal(core.windowsKept, true);
	assert.equal(core.windowsRead, false);
	assert.deepEqual(real.done, [`opened ${core.blank} (ipados-windows)`]);
	// Gone since: seen, as the corner is looked for again.
	real.mode = 'full';
	await resize(device, 600, 800, undefined, hands);
	assert.equal(real.done[1], 'Windowed Apps');
	// On the whole screen nothing is kept.
	const whole = windowed('full', 'full');
	Object.assign(whole.device, { sees: async () => ({ dark: false, reducedMotion: false, bodyText: 17 }), contexts: async () => [] });
	whole.core.clear = true;
	await whole.device.reset();
	assert.equal(whole.core.windowsKept, false);
});

test("Safari's surroundings are measured on the whole screen, as the installed app's are", async () => {
	const { core, device } = windowed('ipados-windows', 'ipados-windows');
	const done: string[] = [];
	Object.assign(device, {
		wholeScreen: async () => void done.push('whole'),
		screenPoints: async () => (done.push('measured'), { bars: { top: 1, bottom: 2 }, controls: [] })
	});
	core.windowsKept = true;
	await device.surroundings!();
	assert.deepEqual(done, ['whole', 'measured']);
});

test('after a browser started again the windows are read anew before a size is asked for', async (t) => {
	t.mock.method(console, 'log', () => {});
	// The suite's own app: started again by the same lines, without Safari's files.
	const { real, core, device, hands } = windowed('full', 'full', { browser: 'wkwebview' });
	await resize(device, 600, 800, undefined, hands);
	assert.equal(core.windowsRead, true);
	// The system took the windows away as the browser started again.
	real.mode = 'full';
	Object.assign(device, { sim: () => ({ terminateApp: async () => {} }), ready: async () => {} });
	await device.reopenNow(core.blank);
	assert.equal(core.windowsRead, false);
	await resize(device, 700, 900, undefined, hands);
	assert.equal(real.done.filter((d) => d === 'Windowed Apps').length, 2);
});
