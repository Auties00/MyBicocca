// The device whole, from `launch` to `close`, over an emulator and an Appium server of the tests' own
// (fixtures/fakeEmulator.ts): what a start does and leaves, and what a failure at any of its steps leaves.
import { PROGRAM } from './fixtures/standInAppium.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, beforeEach, test, type TestContext } from 'node:test';
import { PNG } from 'pngjs';
import { Abandoned, NotPressable, PressCovered } from '../device.ts';
import { CheckedTarget, type Screen } from '../../config/schema.ts';
import { MARKERS } from '../../page/contract.ts';
import { FakeAndroid, FakeAppium, fakeSite, shortPauses } from './fixtures/fakeEmulator.ts';
import { lease } from '../lease.ts';
import { stopMarkers } from './markers.ts';
import type { Site } from '../../site/contract.ts';
import type { AndroidTarget } from './browsers.ts';

const SCREEN: Screen = { text: 1, dark: false, turned: false, navigation: 'threebutton' };
const target = (fields: object) =>
	CheckedTarget.parse({ kind: 'android', runner: 'ubuntu-24.04', id: 'android-test', api: '35', family: 'phone', image: 'playstore', device: 'pixel_5', screens: [SCREEN], ...fields }) as AndroidTarget;
const CHROME = target({ browser: 'chrome', chrome: 'pinned' });
const FIREFOX = target({ browser: 'firefox', browserVersion: '162', image: 'google_apis' });
const captured = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

let android: FakeAndroid;
let appium: FakeAppium;
let results: string;
let port = 0;
let launch: typeof import('./launch.ts').launch;
let pauses: () => void;

before(async () => {
	// Not this machine's emulator asked for its version.
	delete process.env.ANDROID_HOME;
	delete process.env.ANDROID_SDK_ROOT;
	// The port first: drivers.ts reads it once, as it loads.
	const first = new FakeAppium();
	port = await first.listen();
	await first.close();
	process.env.APPIUM_PORT = String(port);
	({ launch } = await import('./launch.ts'));
	pauses = shortPauses();
});
after(async () => {
	pauses();
	await stopMarkers();
});
beforeEach(async () => {
	results = await mkdtemp(join(tmpdir(), 'device-'));
	android = new FakeAndroid(35);
	android.packages.set('org.mozilla.firefox', { version: '162.0.1', running: false });
	android.packages.set('com.android.chrome', { version: '159.0.8154.112', running: false });
	appium = new FakeAppium();
	await appium.listen(port);
});
afterEach(async () => {
	await appium.close();
	await rm(results, { recursive: true, force: true });
});

const WEBVIEW = target({ browser: 'webview', browserVersion: '158', image: 'google_apis' });
const start = (which = CHROME, site = fakeSite()) => launch(which, SCREEN, { site, results, cache: results, emulator: android.emulator() });

test('a start and a close: the session ended, the browser stopped', async () => {
	const device = await start();
	assert.equal(device.info.browserVersion, '159.0.8154.112');
	assert.equal(appium.open.size, 1);
	await device.close();
	assert.equal(appium.open.size, 0, 'no session is left');
	assert.equal(android.packages.get('com.android.chrome')!.running, false);
});

test("a system dialog that keeps coming back ends the start, named, in the emulators' own language", async () => {
	appium.sources = [captured('android-34-launcher-not-responding.xml')];
	const probe = { generation: 0, documents: () => [], next: () => Promise.reject(Error('no document')) };
	await assert.rejects(start(FIREFOX, fakeSite({ probe: probe as unknown as Site['probe'] })), (error: Error) => {
		assert.match(error.message, /did not start: the system kept answering "L'app Avvio app Pixel non risponde" \(waited on three times\)/);
		return true;
	});
	// "Attendi" pressed, never "Chiudi app": closed, the launcher comes back over the browser.
	assert.ok(android.ran(/^input tap 540 1339$/) >= 3);
	assert.equal(android.ran(/^input tap 540 1207$/), 0);
});

/** Firefox's start with this on the screen, its first document there at the fifth look; how it ended. */
async function fiveLooks(source: string): Promise<string> {
	appium.sources = [captured(source)];
	let looks = 0;
	const probe = { generation: 0, documents: () => [], next: () => (++looks < 5 ? Promise.reject(Error('no document')) : Promise.resolve()) };
	return start(FIREFOX, fakeSite({ probe: probe as unknown as Site['probe'] })).then(
		() => 'started',
		(error: Error) => error.message
	);
}

test('an app that stopped, or a dialog of the browser itself, is closed look by look and ends no start', async () => {
	// The start goes on to the document, which this probe does not have.
	assert.match(await fiveLooks('android-34-settings-stopped.xml'), /page is not connected to the probe/);
	assert.match(await fiveLooks('firefox-162-link-menu.xml'), /page is not connected to the probe/);
	// Once a look: closed again at once, Back would go to the page under it.
	assert.equal(android.ran(/^input keyevent 4$/), 4);
});

test('Back is the Back key, never Home', async () => {
	const device = await start();
	// Only Back leads the page to the document before.
	android.keys.set('4', () => (appium.document = '2000 http://127.0.0.1:4002/before'));
	await device.back();
	assert.deepEqual(android.commands.filter((command) => command.startsWith('input keyevent')), ['input keyevent 4']);
	await device.close();
});

test('the engine a browser is based on is told, for every browser that is not Chrome', async () => {
	android.packages.set('it.mybicocca.compat', { version: '1.0', running: false });
	android.packages.set('com.google.android.webview', { version: '158.0.8127.92', running: false });
	appium.contexts = ['NATIVE_APP', 'WEBVIEW_it.mybicocca.compat'];
	const device = await start(WEBVIEW);
	assert.equal(device.info.browserVersion, '158.0.8127.92');
	assert.equal(device.info.basedOn, 'Chromium 159');
	await device.close();
});

test('a start that fails late ends its session and its browser, and fails with its own reason', async () => {
	appium.failing.push(/^POST \/execute\/sync .*userAgent/, /^POST \/context /);
	await assert.rejects(start(), /refused by the test/);
	assert.equal(appium.requests.includes('POST /session'), true, 'it had come as far as a session');
	assert.equal(appium.open.size, 0, 'no session is left');
	assert.equal(android.packages.get('com.android.chrome')!.running, false);
});

test('a session that starts after its scenario ran out of time is ended, not left on the device', async () => {
	const device = await start();
	const leased = lease(device);
	appium.onSession = () => leased.abandon();
	// Opening the browser again is what a scenario does itself; a restart is the suite's own, under no lease.
	await assert.rejects(leased.reopen('http://127.0.0.1:4002/'), Abandoned);
	assert.equal(appium.requests.filter((request) => request === 'POST /session').length, 2);
	assert.equal(appium.open.size, 0, 'neither the first nor the late one is left');
	appium.onSession = undefined;
	await device.close();
});

/** A screen of 400 by 800 pixels, with the three marks on a control at its middle or without. */
function picture(marked: boolean): Buffer {
	const png = new PNG({ width: 400, height: 800 });
	png.data.fill(245);
	if (marked)
		for (const [i, hex] of MARKERS.entries())
			for (let y = 331 + i * 60; y < 349 + i * 60; y++)
				for (let x = 185; x < 215; x++) png.data.set([...Buffer.from(hex.slice(1), 'hex'), 255], 4 * (y * 400 + x));
	return PNG.sync.write(png);
}

/** Chrome on a page with one control at the screen's middle, whose marks show while they are painted; `page` answers otherwise where it says so. */
async function onControl(page: FakeAppium['page']) {
	const device = await start();
	const marks = { painted: false, erased: 0 };
	android.picture = () => picture(marks.painted);
	appium.box = { x: 100, y: 350, width: 200, height: 100 };
	const viewport = { innerWidth: 400, innerHeight: 800, devicePixelRatio: 1, visual: { offsetLeft: 0, offsetTop: 0, width: 400, height: 800, scale: 1 }, scrollX: 0, scrollY: 0 };
	const target = { rect: appium.box, viewport };
	appium.page = { seek: 'found', unseen: '', target, paint: () => void (marks.painted = true), erase: () => void (marks.painted = false, marks.erased++), ...page };
	return { device, marks, target };
}
const BUTTON = { css: 'button', text: 'Accedi' };
/** What `locate` fails with: its class, its words and what it says as data. */
const failure = (device: Awaited<ReturnType<typeof start>>) =>
	device.locate(BUTTON).then(
		() => assert.fail('it was found'),
		(error: unknown) => {
			if (error instanceof NotPressable) return { kind: 'NotPressable', words: error.message, why: error.why, unseen: error.unseen };
			if (error instanceof PressCovered) return { kind: 'PressCovered', words: error.message, by: error.by };
			return { kind: 'another error', words: (error as Error).message };
		}
	);

test('a control no finger can press is told by class: busy, disabled, missing with what the page says of it, or gone', async () => {
	const { device, marks, target } = await onControl({});
	const name = 'button "Accedi"';
	assert.deepEqual(await device.locate(BUTTON), { x: 200, y: 400 }, 'found as it is');

	for (const why of ['busy', 'disabled', 'missing'] as const) {
		appium.page = { ...appium.page, seek: why };
		assert.deepEqual(await failure(device), { kind: 'NotPressable', words: `${name}: ${why}`, why, unseen: '' });
	}
	appium.page = { ...appium.page, unseen: 'button#a: pointer-events none' };
	assert.deepEqual(await failure(device), { kind: 'NotPressable', words: `${name}: missing (button#a: pointer-events none)`, why: 'missing', unseen: 'button#a: pointer-events none' });

	// It went between the search and the first look at its mark.
	appium.page = { ...appium.page, seek: 'found', target: null };
	assert.deepEqual(await failure(device), { kind: 'NotPressable', words: `${name}: nothing is marked`, why: 'gone', unseen: '' });
	// And after its marks were found on the screen.
	marks.erased = 0;
	appium.page = { ...appium.page, target: () => (marks.erased ? null : target) };
	assert.deepEqual(await failure(device), { kind: 'NotPressable', words: `${name}: the control moved before the press: it is gone`, why: 'gone', unseen: '' });
	await device.close();
});

test('a press the page says would meet something else is told by class, with what lies there', async () => {
	const { device } = await onControl({ aimed: 'div.surface' });
	assert.deepEqual(await failure(device), { kind: 'PressCovered', words: 'button "Accedi": the page says a press where it is marked meets div.surface, not the control', by: 'div.surface' });
	await device.close();
});

/** Whether the script a start ran has gone. One that has not is ended here: the test process would wait for it. */
function gone(): boolean {
	try {
		return !process.kill(Number(readFileSync(join(results, 'pid'), 'utf8')), 'SIGKILL');
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === 'ESRCH';
	}
}

test('an Appium the start began itself ends with it, also where no device came of it', async () => {
	await appium.close();
	await writeFile(
		PROGRAM,
		`require('node:fs').writeFileSync(${JSON.stringify(join(results, 'pid'))}, String(process.pid));
require('node:http').createServer((request, response) => response.end('{}')).listen(Number(process.argv[process.argv.indexOf('--port') + 1]), '127.0.0.1');
`
	);
	android.failing.push(/^wm size$/);
	await assert.rejects(start(), /wm size/);
	assert.ok(gone(), 'its process has gone');
});

/** geckodriver stood in for by a script, which Linux runs by its first line, as the runners do: it refuses one address. */
async function geckodriver(t: TestContext, refused: string): Promise<void> {
	const folder = join(results, 'geckodriver-0.37.1');
	await mkdir(folder);
	await writeFile(
		join(folder, 'geckodriver'),
		`#!${process.execPath}
require('node:fs').writeFileSync(${JSON.stringify(join(results, 'pid'))}, String(process.pid));
require('node:http').createServer((request, response) => {
	if (request.method === 'DELETE') require('node:fs').writeFileSync(${JSON.stringify(join(results, 'ended'))}, request.url);
	const refused = request.url === ${JSON.stringify(refused)};
	response.writeHead(refused ? 500 : 200, { 'content-type': 'application/json' });
	response.end(JSON.stringify({ value: refused ? { error: 'session not created', message: 'no Firefox here', stacktrace: '' } : { ready: true, sessionId: 'firefox', capabilities: {} } }));
}).listen(Number(process.argv[process.argv.indexOf('--port') + 1]), '127.0.0.1');
`,
		{ mode: 0o755 }
	);
	process.env.MYBICOCCA_DRIVERS = 'firefox';
	t.after(() => delete process.env.MYBICOCCA_DRIVERS);
}

test('geckodriver that cannot start Firefox is ended with the start', { skip: process.platform === 'win32' }, async (t) => {
	await geckodriver(t, '/session');
	await assert.rejects(start(FIREFOX), /geckodriver could not start Firefox: .*no Firefox here/s);
	assert.ok(gone(), 'its process has gone');
});

test('geckodriver is ended too where Firefox runs and its page does not open', { skip: process.platform === 'win32' }, async (t) => {
	await geckodriver(t, '/session/firefox/url');
	await assert.rejects(start(FIREFOX), /no Firefox here/);
	assert.ok(gone(), 'its process has gone');
	assert.equal(await readFile(join(results, 'ended'), 'utf8'), '/session/firefox', 'and Firefox was ended before it');
});

test('geckodriver is ended too where Firefox runs and the Appium session does not start', { skip: process.platform === 'win32' }, async (t) => {
	await geckodriver(t, 'none');
	appium.failing.push(/^POST \/session /);
	await assert.rejects(start(FIREFOX), /The UiAutomator2 session did not start: .*refused by the test/s);
	assert.ok(gone(), 'its process has gone');
});
