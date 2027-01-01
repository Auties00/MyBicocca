// What puts a target's browser on the emulator, over an emulator of the tests' own (fixtures/fakeEmulator.ts):
// readiness, installs and what is checked after them.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { CheckedTarget } from '../../config/schema.ts';
import type { AndroidPin } from '../../config/pins.ts';
import type { AndroidTarget } from './browsers.ts';
import { FakeAndroid, shortPauses } from './fixtures/fakeEmulator.ts';
import { checkPackaging, provision } from './provision.ts';

const target = (fields: object) =>
	CheckedTarget.parse({ kind: 'android', runner: 'ubuntu-24.04', id: 'android-test', api: '35', family: 'phone', image: 'google_apis', device: 'pixel_5', screens: [{ text: 1, dark: false, turned: false }], ...fields }) as AndroidTarget;
const FIREFOX = target({ browser: 'firefox', browserVersion: '162' });
const WEBVIEW = target({ browser: 'webview', browserVersion: '158' });

let android: FakeAndroid;
let pauses: () => void;
before(() => (pauses = shortPauses()));
after(() => pauses());
beforeEach(() => (android = new FakeAndroid(35)));

/** Puts a pin on the device at the version given, its own unless another is. */
const installing = (version?: string) => ({
	installPin: async (_emulator: unknown, pin: AndroidPin) => void android.packages.set(pin.package, { version: version ?? pin.version, running: false }),
	testApp: async () => 'test-app.apk'
});

test('ready means four looks in a row with the same System UI', async () => {
	// It crashed after the third look, and came back as another process.
	android.systemUi = ['11', '11', '11', '22', '22', '22', '22'];
	await android.emulator().ready();
	assert.equal(android.ran(/^pidof com\.android\.systemui$/), 7);
});

test('an emulator that never settles is not ready, and says so', async () => {
	android.systemUi = [''];
	await assert.rejects(android.emulator().ready(300), /Android did not become ready/);
});

test('an install Android refuses fails at once, with its reason', async () => {
	android.installAnswer = 'Performing Push Install\nFailure [INSTALL_FAILED_VERSION_DOWNGRADE: Downgrade detected]\n';
	await assert.rejects(android.emulator().install(['old.apk']), /Installing old\.apk: .*INSTALL_FAILED_VERSION_DOWNGRADE/s);
	assert.equal(android.ran(/^install /), 1, 'refused once is refused: not asked again');
	android.installAnswer = 'Performing Push Install\nSuccess\n';
	await android.emulator().install(['new.apk']);
});

test("a DevTools socket's forward is taken back, answered or not", async () => {
	await assert.rejects(android.emulator().devtools('chrome_devtools_remote', '/json/version'));
	const [made] = android.commands.filter((command) => /^forward \d+ chrome_devtools_remote$/.test(command));
	assert.ok(made);
	assert.ok(android.commands.includes(`forward --remove ${made.split(' ')[1]}`));
});

test("a target's browser is the pinned version, or provisioning fails", async () => {
	await provision(FIREFOX, 'no-cache', android.emulator(), installing());
	await assert.rejects(provision(FIREFOX, 'no-cache', android.emulator(), installing('161.0')), /Firefox 162\S* was installed, but org\.mozilla\.firefox reports 161\.0/);
});

test('a Trichrome build of Chrome or the WebView is refused before its install; another app is not looked at', async () => {
	const needing = (library: string) => async () => `  E: application (line=1)\n      E: uses-static-library (line=2)\n        A: http://schemas.android.com/apk/res/android:name(0x01010003)="${library}"`;
	const trichrome = needing('com.google.android.trichromelibrary');
	for (const pkg of ['com.android.chrome', 'com.google.android.webview'])
		await assert.rejects(checkPackaging({ what: 'Chrome 1', package: pkg }, 'x.apk', trichrome), /Chrome 1 is a Trichrome build, linked against com\.google\.android\.trichromelibrary/);
	await checkPackaging({ what: 'Chrome 1', package: 'com.android.chrome' }, 'x.apk', needing('org.other.library'));
	await checkPackaging({ what: 'Firefox 1', package: 'org.mozilla.firefox' }, 'x.apk', () => Promise.reject(Error('looked at')));
});

test('the WebView in use is the pinned one, or provisioning fails', async () => {
	android.webview = '158.0.8127.92';
	await provision(WEBVIEW, 'no-cache', android.emulator(), installing());
	// The image's own still in use, though the pinned one is installed.
	android.webview = '133.0.6943.137';
	await assert.rejects(provision(WEBVIEW, 'no-cache', android.emulator(), installing()), /The WebView in use is not com\.google\.android\.webview 158\.0\.8127\.92/);
});
