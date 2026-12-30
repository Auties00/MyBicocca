// The device whole, from `launch` to `close`, over an emulator and an Appium server of the tests' own
// (fixtures/fakeEmulator.ts): what a start does and leaves, and what a failure at any of its steps leaves.
import './fixtures/standInAppium.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { CheckedTarget, type Screen } from '../../config/schema.ts';
import { FakeAndroid, FakeAppium, fakeSite, shortPauses } from './fixtures/fakeEmulator.ts';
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
after(() => pauses());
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
