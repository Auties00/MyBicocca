// Leases end at the device's edge: an abandoned scenario's close, film, liveness check, installed app
// and host commands on the simulator's files all stop before doing anything. Built around a stand-in
// driver and a film process that only records what reaches it; no simulator.
import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { lease } from '../../core/lease.ts';
import { Abandoned, DeviceDied, DeviceFault, SimulatorStill, type DeviceInfo } from '../device.ts';
import { Mappings, SCRIPT_LIMIT, internals } from './device.ts';
import { offsetAlone } from './pictures.ts';
import { desktopAgent, zoomed } from './settings.ts';
import { TOUCH_LIMIT_MS } from './touchBound.ts';
import { SAFARI_TAB_FILES, cameraDenied, cameraIsDenied, clearSafariTabs, readDefault, reboot, removeWebClips, unwriteBars, writeBars } from './provision.ts';
import type { IosTarget } from './versions.ts';

const target: IosTarget = {
	kind: 'ios',
	id: 'ios-18.7-phone-2',
	runner: 'macos-15',
	reportOnly: false,
	browser: 'safari',
	version: '18.7',
	family: 'phone',
	device: 'iPhone 16',
	screen: { text: 1, dark: false, turned: false, bars: 'bottom' }
};
const info: DeviceInfo = { platform: 'ios', browser: 'safari', browserVersion: '18.7', system: 'iOS 18.7', device: 'iPhone 16', screen: '', touch: true };

type Device = InstanceType<typeof internals.IosDevice>;

function setup() {
	const sent: string[] = [];
	const core = new internals.Core(target, target.screen, { udid: 'UDID', version: '18.7', wda: '/wda' }, 'http://127.0.0.1:4000/__ci/blank', '/tmp/results');
	core.browser = {
		sessionId: 'S',
		async deleteSession() {
			sent.push('deleteSession');
		},
		async execute(script: string) {
			sent.push(script);
			return 1;
		}
	} as unknown as WebdriverIO.Browser;
	core.appium.stop = async () => void sent.push('appium.stop');
	const device = new internals.IosDevice(core, info, () => true, 'com.apple.mobilesafari');
	return { core, device, sent };
}

/** A recorder that is still recording, and says what was done to it. */
function recording(sent: string[]) {
	const child = Object.assign(new EventEmitter(), {
		exitCode: null,
		signalCode: null,
		kill: (signal: string) => void sent.push(`kill ${signal}`)
	});
	return { child: child as never, raw: '/tmp/raw.mp4', out: '/tmp/film.mp4', landscape: false };
}

test("an abandoned lease cannot end the session the next scenario uses", async () => {
	const { device, sent } = setup();
	const copy = device.lease();
	copy.abandon();
	await assert.rejects(copy.close(), Abandoned);
	assert.deepEqual(sent, []);
	// The device itself still closes.
	await device.close();
	assert.deepEqual(sent, ['deleteSession', 'appium.stop']);
});

test('a script the page never answers is the browser standing still, after its limit, and is not run again', async (t) => {
	for (const [run, said] of [
		[(d: Device) => d.call('states', [], { again: true }), /no answer to "states" in 120 s/],
		[(d: Device) => d.script('return 1', true), /no answer to a script in 120 s/]
	] as const) {
		const { core, device, sent } = setup();
		device.toWeb = async () => {};
		const answers = core.browser!.execute.bind(core.browser) as (script: string) => Promise<unknown>;
		let silent = true;
		core.browser!.execute = ((script: string) => {
			const answer = answers(script);
			return silent ? new Promise(() => {}) : answer;
		}) as never;
		t.mock.timers.enable({ apis: ['setTimeout'] });
		const asked = run(device).then(
			() => assert.fail('answered'),
			(error: Error) => error
		);
		await new Promise(setImmediate);
		t.mock.timers.tick(SCRIPT_LIMIT - 1);
		assert.equal(await Promise.race([asked, new Promise((r) => setImmediate(() => r('waits')))]), 'waits');
		t.mock.timers.tick(1);
		const error = await Promise.race([asked, new Promise<string>((r) => setImmediate(() => r('still waits')))]);
		t.mock.timers.reset();
		assert.ok(error instanceof DeviceDied, String(error));
		assert.match(error.message, said);
		assert.equal(sent.length, 1);
		// One that answers goes on as before, a refusal too.
		silent = false;
		assert.equal(await device.script('return 1', true), 1);
	}
});

test("an abandoned lease cannot end the next scenario's film", async () => {
	const { core, device, sent } = setup();
	const film = recording(sent);
	core.film = film;
	const copy = device.lease();
	copy.abandon();
	await assert.rejects(copy.film!.stop(), Abandoned);
	assert.deepEqual(sent, []);
	assert.equal(core.film, film);
});

test('an abandoned lease does not check liveness, nor reach the page', async () => {
	const { device, sent } = setup();
	const copy = device.lease();
	copy.abandon();
	await assert.rejects(copy.alive(), Abandoned);
	await assert.rejects(copy.reset(), Abandoned);
	await assert.rejects(copy.press({ css: 'button' }), Abandoned);
	await assert.rejects(copy.call('url', []), Abandoned);
	assert.deepEqual(sent, []);
});

test("an installed app of an abandoned lease does not press Home on the next scenario's browser", async () => {
	const { core, sent } = setup();
	const app = new internals.IosDevice(core, info, () => true, undefined, async () => void sent.push('home'));
	const { within, abandon } = lease({});
	await within(async () => {
		abandon('given up');
		await assert.rejects(app.close(), Abandoned);
	});
	assert.deepEqual(sent, []);
});

test("host commands on the simulator's files stop before running for an abandoned lease", async () => {
	const { within, abandon } = lease({});
	await within(async () => {
		abandon('given up');
		await assert.rejects(clearSafariTabs('UDID'), Abandoned);
		await assert.rejects(removeWebClips('UDID'), Abandoned);
		await assert.rejects(cameraDenied('UDID', true), Abandoned);
		await assert.rejects(cameraIsDenied('UDID'), Abandoned);
		await assert.rejects(writeBars('UDID', target, 'bottom'), Abandoned);
		await assert.rejects(unwriteBars('UDID', target, 'bottom'), Abandoned);
		await assert.rejects(readDefault('UDID', '/plist', 'Key'), Abandoned);
		await assert.rejects(reboot('UDID', target), Abandoned);
	});
});

test("Safari's tabs go from the simulator's own Library/Safari, and nothing else of Safari's there", async () => {
	const set = await mkdtemp(join(tmpdir(), 'devices-'));
	const before = process.env.SIMCTL_DEVICE_SET;
	process.env.SIMCTL_DEVICE_SET = set;
	try {
		const safari = join(set, 'UDID/data/Library/Safari');
		await mkdir(safari, { recursive: true });
		for (const name of [...SAFARI_TAB_FILES, 'Bookmarks.db']) await writeFile(join(safari, name), '');
		await clearSafariTabs('UDID');
		assert.deepEqual(await readdir(safari), ['Bookmarks.db']);
	} finally {
		if (before === undefined) delete process.env.SIMCTL_DEVICE_SET;
		else process.env.SIMCTL_DEVICE_SET = before;
		await rm(set, { recursive: true, force: true });
	}
});

test('page-side proofs: the desktop site is a Mac, Page Zoom narrows the viewport', () => {
	assert.equal(desktopAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7 Safari/605.1.15'), true);
	assert.equal(desktopAgent('Mozilla/5.0 (iPad; CPU OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7 Mobile/15E148 Safari/604.1'), false);
	assert.equal(desktopAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15'), false);
	// 390 CSS pixels at 100% are 260 at 150%.
	assert.equal(zoomed(260, (390 * 100) / 150), true);
	assert.equal(zoomed(390, (390 * 100) / 150), false);
	assert.equal(zoomed(1170, (390 * 100) / 50 + 300), false);
});

test('a word typed is waited for until the page has it all; one with letters lost, doubled or out of place fails at once', { timeout: 60_000 }, async () => {
	const { core, device } = setup();
	let held = ['O', 'Orario'];
	Object.assign(core.browser, {
		getAppiumContexts: async () => [{ id: 'WEBVIEW_1.1', url: 'http://127.0.0.1:4000/' }],
		switchAppiumContext: async () => {},
		findElements: async () => [{ 'element-6066-11e4-a52f-4d0cdf86b8b9': 'field' }],
		elementClear: async () => {},
		elementSendKeys: async () => {},
		execute: async () => (held.length > 1 ? held.shift() : held[0])
	});
	Object.assign(device, { press: async () => {}, keysUp: async () => {} });
	await device.fill({ css: 'input' }, 'Orario');
	assert.match(device.actionNotes!().join(), /late word: input held "O" at first, all of "Orario" \d+ ms after/);
	// A rich text's last space does not break until the next letter comes (iOS 27.0, CI run 52878852159).
	held = ['Relazione\u00a0', 'Relazione di\u00a0', 'Relazione di prova'];
	await device.fill({ css: 'main [contenteditable]' }, 'Relazione di prova');
	held = ['Relazione\u00a0di prova'];
	await assert.rejects(device.fill({ css: 'main [contenteditable]' }, 'Relazione di prova'), /holds "Relazione.di prova" after typing/, 'one that stays inside the text');
	const [late] = device.events!();
	assert.ok(late.event === 'late-word' && late.ms >= 500, JSON.stringify(late));
	const slow = Date.now();
	Object.assign(core.browser, { execute: async () => (Date.now() - slow < 6000 ? 'O' : 'Orario') });
	await device.fill({ css: 'input' }, 'Orario');
	Object.assign(core.browser, { execute: async () => (held.length > 1 ? held.shift() : held[0]) });
	for (const wrong of ['Orao', 'Orrario', 'Oraroi', 'Orarioo']) {
		held = [wrong, 'Orario'];
		await assert.rejects(device.fill({ css: 'input' }, 'Orario'), new RegExp(`input holds "${wrong}" after typing "Orario"`));
	}
	held = ['Orar'];
	await assert.rejects(device.fill({ css: 'input' }, 'Orario'), /input holds "Orar" after typing "Orario"/, 'an end that never comes');
});

test("desktop font settings are refused unless at their defaults", async () => {
	const { device, sent } = setup();
	await assert.rejects(device.apply({ fontSize: 20 }), /no default font size/);
	await assert.rejects(device.apply({ minimumFontSize: 9 }), /no minimum font size/);
	await device.apply({ fontSize: 16, minimumFontSize: 0 });
	assert.deepEqual(sent, []);
});

test('opened(): the lease is checked, and what cannot open a second window says so', async () => {
	const { device, core, sent } = setup();
	const copy = device.lease();
	copy.abandon();
	await assert.rejects(copy.opened!(), Abandoned);
	// Nothing was pressed or opened yet on this device.
	await assert.rejects(device.opened(), /No press or navigation came before/);
	const web = new internals.IosDevice(
		new internals.Core({ ...target, browser: 'wkwebview' }, target.screen, { udid: 'UDID', version: '18.7', wda: '/wda' }, 'http://127.0.0.1:4000/__ci/blank', '/tmp/results'),
		info,
		() => true
	);
	await assert.rejects(web.opened(), /loads window\.open into its one web view/);
	assert.deepEqual(sent, []);
	void core;
});

test('a page the inspector newly lists does not take the context the suite chose', async () => {
	const { core, device } = setup();
	const switched: string[] = [];
	let listed = [{ id: 'NATIVE_APP' }, { id: 'WEBVIEW_1.1', url: 'http://127.0.0.1:4000/login' }];
	Object.assign(core.browser, {
		getAppiumContexts: async () => listed,
		switchAppiumContext: async (id: string) => void switched.push(id)
	});
	await device.toWeb();
	assert.deepEqual(switched, ['WEBVIEW_1.1']);
	// A window the page opened: Appium may now answer from it under WEBVIEW_1.1's name.
	listed = [...listed, { id: 'WEBVIEW_1.2', url: 'http://127.0.0.1:4000/login/moodle-remote' }];
	await device.toWeb();
	// Appium is let finish with the window it follows, out of any web view first, before the page is chosen again.
	assert.deepEqual(switched, ['WEBVIEW_1.1', 'NATIVE_APP', 'WEBVIEW_1.2', 'WEBVIEW_1.1']);
	// Seen once: no switch on every call after.
	await device.toWeb();
	assert.deepEqual(switched, ['WEBVIEW_1.1', 'NATIVE_APP', 'WEBVIEW_1.2', 'WEBVIEW_1.1']);
	// Another app's page: Appium does not follow that one.
	switched.length = 0;
	listed = [...listed, { id: 'WEBVIEW_2.1', url: 'http://127.0.0.1:4000/login' }];
	await device.toWeb();
	assert.deepEqual(switched.filter((id) => id === 'WEBVIEW_2.1'), []);
	assert.equal(switched.at(-1), 'WEBVIEW_1.1');
});

test('a newly listed page that never answers is given up, and the page is chosen again', async (t) => {
	const { core, device } = setup();
	const switched: string[] = [];
	let listed = [{ id: 'NATIVE_APP' }, { id: 'WEBVIEW_1.1', url: 'http://127.0.0.1:4000/login' }];
	Object.assign(core.browser, {
		getAppiumContexts: async () => listed,
		switchAppiumContext: async (id: string) => {
			switched.push(id);
			if (id === 'WEBVIEW_1.2') await new Promise(() => {});
		}
	});
	await device.toWeb();
	listed = [...listed, { id: 'WEBVIEW_1.2', url: 'http://127.0.0.1:4000/login/moodle-remote' }];
	t.mock.timers.enable({ apis: ['setTimeout'] });
	let done = false;
	const back = device.toWeb().then(() => (done = true));
	const pass = async (ms: number) => {
		for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
		t.mock.timers.tick(ms);
		for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
	};
	await pass(59_000);
	assert.equal(done, false);
	assert.equal(switched.at(-1), 'WEBVIEW_1.2');
	await pass(1_000);
	await back;
	assert.equal(switched.at(-1), 'WEBVIEW_1.1');
});

/**
 * Appium's choosing as its source has it (appium-xcuitest-driver 13.11.1, context.ts; appium-remote-debugger
 * 19.1.47, rpc-client.ts), with the time a page's target takes to come: a target goes to the page asked for last,
 * and that page loses its own when the new one does not answer for it.
 */
function follower(targetAfter: number) {
	const targets = new Map([['WEBVIEW_1.1', 'its own']]);
	const waits = new Map<string, Promise<void>>();
	let current = 'WEBVIEW_1.1', pending = current;
	const select = async (id: string) => {
		await waits.get(id);
		pending = id;
		if (targets.has(id)) return;
		const come = new Promise<void>((resolve) =>
			setTimeout(() => {
				if (pending === id) targets.set(id, 'its own');
				else targets.delete(pending);
				resolve();
			}, targetAfter)
		);
		waits.set(id, come);
		await come;
	};
	return {
		opens: (id: string) => {
			current = id;
			void select(id);
		},
		switchAppiumContext: async (id: string) => {
			if (id === current) return;
			current = id;
			if (id !== 'NATIVE_APP') await select(id);
		},
		execute: async () => {
			if (!targets.has(current)) throw Error(`No targets could be matched for the app 'PID:1' and page '${current.split('.')[1]}' after 30000ms`);
			return current;
		}
	};
}

for (const after of [0, 50, 400])
	test(`a tab the page opened, its target ${after} ms late, does not cost the page its own`, async () => {
		const { core, device } = setup();
		const appium = follower(after);
		let listed = [{ id: 'NATIVE_APP' }, { id: 'WEBVIEW_1.1', url: 'http://127.0.0.1:4000/login' }];
		Object.assign(core.browser, { getAppiumContexts: async () => listed, switchAppiumContext: appium.switchAppiumContext, execute: appium.execute });
		await device.toWeb();
		listed = [...listed, { id: 'WEBVIEW_1.2', url: 'http://127.0.0.1:4000/login/moodle-remote' }];
		appium.opens('WEBVIEW_1.2');
		assert.equal(await device.script('return 1', true), 'WEBVIEW_1.1');
		await new Promise((resolve) => setTimeout(resolve, after + 50));
		assert.equal(await device.script('return 1', true), 'WEBVIEW_1.1', 'and once the tab is there');
	});

test("a Home Screen web app is asked itself while Safari's page is still listed behind it", async () => {
	const { core } = setup();
	const url = 'http://127.0.0.1:4000/settings/security';
	const safari = { id: 'WEBVIEW_1.1', url, bundleId: 'com.apple.mobilesafari' };
	const installed = { id: 'WEBVIEW_2.1', url, bundleId: 'com.apple.SafariViewService' };
	// Appium as it is: choosing the context it already has does nothing, and reading the list turns to the first app.
	let context = 'NATIVE_APP', asked = '', switches = 0;
	let listed = [{ id: 'NATIVE_APP' }, safari, installed];
	Object.assign(core.browser, {
		getAppiumContexts: async () => {
			asked = listed[1].id;
			return listed;
		},
		switchAppiumContext: async (id: string) => {
			switches++;
			if (id !== context) asked = id;
			context = id;
		},
		execute: async () => asked
	});
	const app = new internals.IosDevice(core, info, (c) => c.bundleId === installed.bundleId);
	core.expected = url;
	assert.equal(await app.script('return 1', true), 'WEBVIEW_2.1', 'as soon as it is found');
	assert.equal(await app.script('return 1', true), 'WEBVIEW_2.1', 'and at every question after');
	assert.equal(await app.script('return 1', false), 'WEBVIEW_2.1', 'also where the list is read twice');
	// Safari suspended: listed no more, and nothing is chosen again.
	listed = [{ id: 'NATIVE_APP' }, installed];
	switches = 0;
	assert.equal(await app.script('return 1', true), 'WEBVIEW_2.1');
	assert.equal(switches, 0);
	// The app has ended while Safari is listed: Safari's page doesn't answer in its place.
	listed = [{ id: 'NATIVE_APP' }, safari];
	await assert.rejects(app.toWeb(0), /did not appear in the web inspector/);
	assert.equal(switches, 0);
	// Opened again, it runs under another process.
	listed = [{ id: 'NATIVE_APP' }, safari, { ...installed, id: 'WEBVIEW_3.1' }];
	assert.equal(await app.script('return 1', true), 'WEBVIEW_3.1');
	// The page added but opened in Safari itself: Safari's page is never taken for the app's.
	listed = [{ id: 'NATIVE_APP' }, safari];
	core.context = undefined;
	switches = 0;
	await assert.rejects(app.toWeb(0), /did not appear in the web inspector/);
	assert.equal(switches, 0);
});

test('two blank pages are only Safari starting; the page is taken once it says its address', async () => {
	const { core, device } = setup();
	const switched: string[] = [];
	const page = { id: 'WEBVIEW_2.1', url: 'http://127.0.0.1:4000/services/coffeecapp' };
	// iOS 15.5, Safari opened anew: nothing, two pages at about:blank, then the one page there was.
	const answers = [[], [{ id: 'WEBVIEW_2.1', url: 'about:blank' }, { id: 'WEBVIEW_2.2', url: 'about:blank' }], [page]];
	Object.assign(core.browser, {
		getAppiumContexts: async () => (answers.length > 1 ? answers.shift() : answers[0]),
		switchAppiumContext: async (id: string) => void switched.push(id)
	});
	core.expected = page.url;
	await device.toWeb();
	assert.deepEqual(switched, ['WEBVIEW_2.1']);
});

test('blank pages that stay blank are named, and two pages with addresses at once', async () => {
	const blank = (id: string) => ({ id, url: 'about:blank' });
	const { core, device } = setup();
	Object.assign(core.browser, { getAppiumContexts: async () => [blank('WEBVIEW_2.1'), blank('WEBVIEW_2.2')] });
	core.expected = 'http://127.0.0.1:4000/services';
	const began = Date.now();
	await assert.rejects(device.toWeb(), /2 pages could be the browser's \(about:blank, about:blank\), 0 of them at/);
	assert.ok(Date.now() - began >= 9000, `after ${Date.now() - began} ms`);
	const two = setup();
	Object.assign(two.core.browser, { getAppiumContexts: async () => ['/a', '/b'].map((path, i) => ({ id: `WEBVIEW_2.${i + 1}`, url: `http://127.0.0.1:4000${path}` })) });
	two.core.expected = 'http://127.0.0.1:4000/services';
	const then = Date.now();
	await assert.rejects(two.device.toWeb(), /2 pages could be the browser's/);
	assert.ok(Date.now() - then < 900, `after ${Date.now() - then} ms`);
});

test("iOS 15: a control outside the visible part by Safari's offset alone is looked for on the screen; one really outside is not", () => {
	const outside = 'Control outside visible viewport';
	// CI run 51320866412, iOS 15.5: the PIN field drawn whole above the keys, by the screen.
	assert.equal(offsetAlone({ violation: outside, left: 0, top: 133.5, width: 667, height: 107.5, rect: [185.5, 58, 507.5, 102] }), true);
	assert.equal(offsetAlone({ violation: outside, left: 0, top: 203, width: 667, height: 116.5, rect: [185.5, 66.5, 507.5, 110.5] }), true);
	// Below the visible height, or beside it: outside whatever the offset.
	assert.equal(offsetAlone({ violation: outside, left: 0, top: 133.5, width: 667, height: 107.5, rect: [185.5, 90, 507.5, 134] }), false);
	assert.equal(offsetAlone({ violation: outside, left: 0, top: 133.5, width: 667, height: 107.5, rect: [600, 58, 700, 102] }), false);
	// No offset to blame, or another violation: the page's word stands.
	assert.equal(offsetAlone({ violation: outside, left: 0, top: 0, width: 667, height: 107.5, rect: [185.5, 120, 507.5, 160] }), false);
	assert.equal(offsetAlone({ violation: 'Horizontal page overflow', left: 0, top: 133.5, width: 667, height: 107.5, rect: [185.5, 58, 507.5, 102] }), false);
});

/** A stand-in session over a page: what covers it, whether the keyboard is up, whether the web view takes touches. */
function covered(state: { covers: Record<string, string>; keyboard: boolean; hittable: boolean; title?: string }) {
	const { core, device } = setup();
	const clicks: string[] = [];
	Object.assign(core.browser, {
		switchAppiumContext: async () => {},
		isKeyboardShown: async () => state.keyboard,
		findElements: async (using: string, value: string) => {
			if (using === '-ios class chain') return value.includes('WebView/**') ? [] : [{ ELEMENT: 'webview' }];
			if (value.includes('PopoverDismissRegion') && value.includes('Alert')) return Object.keys(state.covers).map((ELEMENT) => ({ ELEMENT }));
			if (value.includes('NavigationBar')) return state.title ? [{ ELEMENT: 'bar' }] : [];
			return [];
		},
		isElementDisplayed: async () => true,
		getElementAttribute: async (id: string, name: string) =>
			name === 'hittable' ? String(state.hittable) : name === 'label' ? (id === 'bar' ? state.title : state.covers[id]) ?? '' : null,
		elementClick: async (id: string) => void clicks.push(id)
	});
	return { device, clicks };
}

test("a sheet in the keyboard's place is declined and the field pressed again, which brings the keys", async () => {
	const { core, device } = setup();
	const clicks: string[] = [];
	const wanted: Record<string, string> = { 'Never Forget a Password Again': 'sheet', 'Not Now': 'not-now' };
	Object.assign(core.browser, {
		switchAppiumContext: async () => {},
		isKeyboardShown: async () => clicks.includes('the field'),
		findElements: async (using: string, value: string) => {
			if (using === '-ios class chain' || clicks.length) return [];
			return Object.entries(wanted).flatMap(([label, ELEMENT]) => (value.includes(`"${label}"`) ? [{ ELEMENT }] : []));
		},
		isElementDisplayed: async () => true,
		getElementAttribute: async () => '',
		elementClick: async (id: string) => void clicks.push(id)
	});
	const field = device as unknown as { keysUp(css: string): Promise<void>; press(what: { css: string }): Promise<void> };
	field.press = async ({ css }) => void clicks.push(css === 'input' ? 'the field' : css);
	await field.keysUp('input');
	assert.deepEqual(clicks, ['not-now', 'the field']);
});

/** Lets a test's stand-ins take time without waiting for it. */
function clock() {
	const now = Date.now;
	let ahead = 0;
	Date.now = () => now() + ahead;
	return { pass: (ms: number) => void (ahead += ms), end: () => void (Date.now = now) };
}

test('the keys are looked for after the second press too, however long declining and pressing took', async () => {
	const { core, device } = setup();
	const time = clock();
	const did: string[] = [];
	const wanted: Record<string, string> = { 'Never Forget a Password Again': 'sheet', 'Not Now': 'not-now' };
	Object.assign(core.browser, {
		switchAppiumContext: async () => {},
		isKeyboardShown: async () => did.includes('the field'),
		findElements: async (using: string, value: string) =>
			using === '-ios class chain' || did.length ? [] : Object.entries(wanted).flatMap(([label, ELEMENT]) => (value.includes(`"${label}"`) ? [{ ELEMENT }] : [])),
		isElementDisplayed: async () => true,
		getElementAttribute: async () => '',
		elementClick: async (id: string) => void did.push(id)
	});
	const field = device as unknown as { keysUp(css: string): Promise<void>; press(what: { css: string }): Promise<void> };
	// iOS 27.2, CI run 52672200497: declined at 14 s, pressed again by 24 s, the keys there at 27 s.
	field.press = async () => {
		time.pass(22_000);
		did.push('the field');
	};
	try {
		await field.keysUp('input');
	} finally {
		time.end();
	}
	assert.deepEqual(did, ['not-now', 'the field']);
});

/**
 * An iPad with its keyboard minimized to the bar: `opens` is the press of the bar's button that opens the menu, if
 * any, and `shows` the press of the menu's "Show Keyboard" that works; `menuGoes`: the menu closes with it, keys or not.
 */
async function minimized({ opens, late = 0, keysCome = true, shows = 1, menuGoes = false }: { opens: number; late?: number; keysCome?: boolean; shows?: number; menuGoes?: boolean }) {
	const { core, device } = setup();
	Object.assign(core.target, { family: 'tablet' });
	const time = clock();
	const clicks: string[] = [];
	let menuAt = Infinity;
	Object.assign(core.browser, {
		switchAppiumContext: async () => {},
		isKeyboardShown: async () => {
			// Where they never come, each look takes its second on the test's clock alone.
			if (!keysCome || opens > 2) time.pass(1000);
			return keysCome && clicks.filter((id) => id === 'show').length >= shows;
		},
		getWindowSize: async () => ({ width: 820, height: 1180 }),
		getWindowRect: async () => ({ x: 0, y: 0, width: 820, height: 1180 }),
		findElements: async (_: string, value: string) => {
			if (value.includes('"Show Keyboard"')) return Date.now() >= menuAt && !(menuGoes && clicks.includes('show')) ? [{ ELEMENT: 'show' }] : [];
			// The page's own button of that name stands in the upper half and is none of the bar's.
			return value.includes('CONTAINS[c] "keyboard"') ? [{ ELEMENT: 'upper' }, { ELEMENT: 'bar' }] : [];
		},
		isElementDisplayed: async () => true,
		getElementRect: async (id: string) => ({ x: 496, y: id === 'bar' ? 1111 : 200, width: 41, height: 45 }),
		getElementAttribute: async () => 'Keyboard',
		elementClick: async (id: string) => {
			clicks.push(id);
			if (id === 'bar' && clicks.length === opens) menuAt = Date.now() + late;
		}
	});
	const window = { width: 820, height: 1180 };
	const field = device as unknown as { keysUp(css: string): Promise<void>; native: { window(): Promise<object> }; keyboardEvidence(): Promise<string>; acted: string[]; events(): unknown[] };
	field.native.window = async () => window;
	field.keyboardEvidence = async () => {
		time.end();
		return 'kept';
	};
	const done = field.keysUp('input').finally(time.end);
	const failed = await done.then(() => undefined, (error: Error) => error.message);
	return { clicks, acted: field.acted, events: field.events(), failed };
}

test("a minimized keyboard's bar: its menu is waited for, and a press that opened none is made once more", async () => {
	const slow = await minimized({ opens: 1, late: 1500 });
	assert.deepEqual([slow.clicks, slow.failed], [['bar', 'show'], undefined], 'a menu on its way is not closed by a second press');
	assert.equal(slow.acted.length, 0);
	// iPadOS 26.0, CI run 52676678460: the button tapped, no menu.
	const lost = await minimized({ opens: 2 });
	assert.deepEqual([lost.clicks, lost.failed], [['bar', 'bar', 'show'], undefined]);
	assert.match(lost.acted.join(), /"Keyboard" of the minimized keyboard's bar opened no menu, pressed once more/);
	assert.deepEqual(lost.events, [{ event: 'pressed-again', why: 'menu' }]);
});

test("a minimized keyboard's menu whose press did nothing is pressed once more, and only while it still stands", { timeout: 60_000 }, async () => {
	// iPadOS 26.0, CI run 52752408751: "Show Keyboard" tapped, the menu there 40 s later, no keys.
	const lost = await minimized({ opens: 1, shows: 2 });
	assert.deepEqual([lost.clicks, lost.failed], [['bar', 'show', 'show'], undefined]);
	assert.match(lost.acted.join(), /"Show Keyboard" of the minimized keyboard's menu did nothing in 5 s, the menu still there: pressed once more/);
	assert.deepEqual(lost.events, [{ event: 'pressed-again', why: 'menu' }]);
	const gone = await minimized({ opens: 1, keysCome: false, menuGoes: true });
	assert.deepEqual(gone.clicks, ['bar', 'show'], 'a menu that closed took the press');
	assert.match(gone.failed!, /\(for the minimized keyboard: "Keyboard", then "Show Keyboard"\); kept/);
	assert.deepEqual(gone.acted, []);
});

test('a minimized keyboard that never comes fails the field and tells every step', { timeout: 60_000 }, async () => {
	const never = await minimized({ opens: 9 });
	assert.deepEqual(never.clicks, ['bar', 'bar'], 'pressed twice, not without end');
	assert.match(never.failed!, /the software keyboard.* \(for the minimized keyboard: "Keyboard", then no menu in 5 s, then "Keyboard", then no menu in 5 s\); kept/);
	const dead = await minimized({ opens: 1, keysCome: false });
	assert.deepEqual(dead.clicks, ['bar', 'show', 'show'], 'pressed twice, not without end');
	assert.match(dead.failed!, /\(for the minimized keyboard: "Keyboard", then "Show Keyboard", then "Show Keyboard"\); kept/);
});

test("a sheet's declining button below its end is scrolled into sight, then pressed", async () => {
	const { core, device } = setup();
	const did: string[] = [];
	const wanted: Record<string, string> = { 'Never Forget a Password Again': 'sheet', 'Not Now': 'not-now' };
	Object.assign(core.browser, {
		switchAppiumContext: async () => {},
		isKeyboardShown: async () => did.includes('the field'),
		findElements: async (using: string, value: string) => {
			if (using === '-ios class chain' || did.includes('not-now')) return [];
			return Object.entries(wanted).flatMap(([label, ELEMENT]) => (value.includes(`"${label}"`) ? [{ ELEMENT }] : []));
		},
		isElementDisplayed: async (id: string) => id === 'sheet' || did.includes('scrolled'),
		getElementRect: async () => ({ x: 36, y: 892, width: 330, height: 45 }),
		execute: async (name: string, { fromY, toY }: Record<string, number>) => {
			assert.equal(name, 'mobile: dragFromToWithVelocity');
			// Within the sheet, which starts at 482, and up.
			assert.ok(fromY < 874 && toY > 482 && toY < fromY);
			did.push('scrolled');
		},
		getElementAttribute: async () => '',
		elementClick: async (id: string) => void did.push(id)
	});
	const field = device as unknown as { keysUp(css: string): Promise<void>; press(what: { css: string }): Promise<void>; screenPoints(): Promise<object> };
	field.screenPoints = async () => ({ screen: { width: 402, height: 874 } });
	field.press = async ({ css }) => void did.push(css === 'input' ? 'the field' : css);
	await field.keysUp('input');
	assert.deepEqual(did, ['scrolled', 'not-now', 'the field']);
});

test("the page is not flicked: no other popup's button is sought out of sight, and a sheet may go before the flick", async () => {
	const answer = async (labels: Record<string, string>, shown: string, goes: boolean) => {
		const { core, device } = setup();
		const did: string[] = [];
		let there = true;
		Object.assign(core.browser, {
			switchAppiumContext: async () => {},
			isKeyboardShown: async () => false,
			findElements: async (using: string, value: string) =>
				using === '-ios class chain' || !there ? [] : Object.entries(labels).flatMap(([label, ELEMENT]) => (value.includes(`"${label}"`) ? [{ ELEMENT }] : [])),
			isElementDisplayed: async (id: string) => id === shown,
			getElementRect: async () => ({ x: 36, y: 892, width: 330, height: 45 }),
			execute: async (name: string) => void did.push(name),
			elementClick: async (id: string) => void did.push(id)
		});
		const screen = device as unknown as { answer(): Promise<string[]>; screenPoints(): Promise<object> };
		// With `goes`, gone once the screen is measured.
		screen.screenPoints = async () => ((there = !goes), { screen: { width: 402, height: 874 } });
		assert.deepEqual(await screen.answer(), []);
		return did;
	};
	assert.deepEqual(await answer({ 'strong password': 'suggestion', Close: 'a tab' }, 'suggestion', false), []);
	assert.deepEqual(await answer({ 'Never Forget a Password Again': 'sheet', 'Not Now': 'not-now' }, 'sheet', true), []);
});

test("what of the browser's own covers the page is named: an alert, a sheet or menu, or a modal over an untouchable page", async () => {
	assert.deepEqual(await covered({ covers: {}, keyboard: false, hittable: true }).device.popups.windows(), []);
	assert.deepEqual(await covered({ covers: { a: 'Enable Translation?' }, keyboard: false, hittable: true }).device.popups.windows(), ['Enable Translation?']);
	// iPadOS 15's site settings over Safari (CI run 51320866412): no alert, the page takes no touch.
	assert.deepEqual(await covered({ covers: {}, keyboard: false, hittable: false, title: 'Settings for 127.0.0.1' }).device.popups.windows(), [
		'Settings for 127.0.0.1 over the page, which takes no touch'
	]);
	// The keys over the page's middle are not something left over it.
	assert.deepEqual(await covered({ covers: {}, keyboard: true, hittable: false }).device.popups.windows(), []);
});

test('a calibration is kept for its shape only while nothing moves the page on the screen', () => {
	const mapping = { offsetX: 0, offsetY: 60, pixelRatioX: 1, pixelRatioY: 1 } as never;
	const maps = new Mappings();
	maps.set('P 390x664', mapping, true);
	assert.ok(maps.calibrated.has('P 390x664'));
	// Another shape (turned, zoomed, another window) has a key of its own, not calibrated.
	assert.ok(!maps.calibrated.has('L 844x290'));
	// A mapping the markers taught replaces the calibration's: the next reset measures again.
	maps.set('P 390x664', mapping);
	assert.ok(!maps.calibrated.has('P 390x664'));
	maps.set('P 390x664', mapping, true);
	// The bars folded: guesses go, the calibration of the blank page stays.
	maps.set('P 390x720', mapping);
	maps.dropGuesses();
	assert.deepEqual([...maps.keys()], ['P 390x664']);
	assert.ok(maps.calibrated.has('P 390x664'));
	// Bars placed, a page zoom, a window, a turn, a new session: all of it goes.
	maps.clear();
	assert.equal(maps.size, 0);
	assert.equal(maps.calibrated.size, 0);
});

test("Safari's tabs are cleared from both of its databases: before Safari 15, and from it", () => {
	for (const db of ['BrowserState.db', 'SafariTabs.db']) for (const end of ['', '-wal', '-shm']) assert.ok(SAFARI_TAB_FILES.includes(db + end), db + end);
});

test("the device's own touches are bounded, and the simulator itself is asked, not the browser's driver", { timeout: 60_000 }, async (t) => {
	const { core, device } = setup();
	Object.assign(core.browser, { execute: () => new Promise(() => {}) });
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const touch = device.native.browser.execute('mobile: tap', { x: 1, y: 1 }).then(
		() => undefined,
		(error: unknown) => error
	);
	t.mock.timers.tick(TOUCH_LIMIT_MS);
	// No simulator by this id, or no simctl at all: nothing told of it, so no stall (a stall runs the scenario again).
	const error = await touch;
	assert.ok(error instanceof DeviceDied && error.cause instanceof DeviceFault && !(error.cause instanceof SimulatorStill), String(error));
	assert.match(error.message, /could not be told/);
});

test('a form of Add to Home Screen left open starts the browser again before anything of the next scenario', async () => {
	const { core, device, sent } = setup();
	core.formLeft = true;
	const again = Error('started again');
	device.reopenNow = async (url) => {
		sent.push(`start ${url}`);
		throw again;
	};
	await assert.rejects(device.reset(), again);
	assert.deepEqual(sent, [`start ${core.blank}`]);
	// Not started: the next reset tries it again.
	assert.equal(core.formLeft, true);
});
