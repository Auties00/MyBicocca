import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CheckedTarget } from '../../config/schema.ts';
import {
	APPS,
	FIREFOX_PREFS,
	chromiumFlags,
	commandLine,
	driving,
	geckoConfig,
	toStop,
	type AndroidTarget
} from './browsers.ts';
import {
	appiumCapabilities,
	appiumListsSocket,
	chromedriverCapabilities,
	chromiumMilestone,
	devtoolsSockets,
	geckoCapabilities,
	pickContext,
	socketFrom,
	targetsText
} from './capabilities.ts';
import { geckodriverArgs } from './drivers.ts';
import { basename } from 'node:path';
import { AREAS, suiteFiles } from '../../cli/common.ts';
import { IMAGE_CHROME } from '../../config/android.ts';
import { lowest } from '../../config/support.ts';
import { readLock } from '../../config/releases.ts';
import { resolveChromedriver } from '../releases.ts';
import { runnerInputs, systemImage } from './emulator.ts';
import { CHROMIUM_POLICIES, missingPolicies, ownerIn, POLICY_PREFS, policiesNotApplied, reachedTestDpc, restrictionsCommand, restrictionsSet } from './policies.ts';

/** A target as the matrix would write it: checked by the schema, so tests use valid values only. */
const target = (fields: Partial<AndroidTarget>): AndroidTarget =>
	CheckedTarget.parse({
		kind: 'android',
		runner: 'ubuntu-24.04',
		id: 'android-test',
		browser: 'chrome',
		api: '35',
		family: 'phone',
		image: 'playstore',
		device: 'pixel_5',
		screens: [{ text: 1, dark: false, turned: false }],
		...(fields.browser === undefined || fields.browser === 'chrome' ? { chrome: 'pinned' } : {}),
		...fields
	}) as AndroidTarget;

test('Chrome: a session that attaches chromedriver to the running browser on its socket', () => {
	const caps = appiumCapabilities({ serial: 'emulator-5554', driving: 'chromedriver', app: APPS.chrome, chromedriverDir: '/cache/cd' });
	assert.equal(caps['appium:automationName'], 'UiAutomator2');
	assert.equal(caps['appium:udid'], 'emulator-5554');
	assert.equal(caps['appium:noReset'], true);
	// No shorter than our own adb commands have (adb.ts `connect`).
	assert.ok(Number(caps['appium:adbExecTimeout']) >= 90_000);
	assert.equal(caps['appium:disableWindowAnimation'], false);
	assert.equal(caps.browserName, undefined, 'a browserName session would start Chrome itself');
	assert.equal(caps['appium:androidDeviceSocket'], 'chrome_devtools_remote');
	assert.equal(caps['appium:chromedriverExecutableDir'], '/cache/cd');
	assert.deepEqual(caps['appium:chromeOptions'], {
		androidPackage: 'com.android.chrome',
		androidUseRunningApp: true,
		androidExecName: 'chrome',
		androidDeviceSocket: 'chrome_devtools_remote'
	});
});

test('Opera; the WebView app; probe sessions stay native', () => {
	const opera = appiumCapabilities({ serial: 's', driving: 'chromedriver', app: APPS.opera, socket: 'com.opera.browser_devtools_remote' });
	assert.equal(opera['appium:androidDeviceSocket'], 'com.opera.browser_devtools_remote');
	const webview = appiumCapabilities({ serial: 's', driving: 'chromedriver' });
	assert.deepEqual(webview['appium:chromeOptions'], { androidPackage: 'it.mybicocca.compat', androidUseRunningApp: true });
	assert.equal(webview['appium:androidDeviceSocket'], undefined);
	const probe = appiumCapabilities({ serial: 's', driving: 'probe', app: APPS.firefox });
	assert.equal(probe['appium:chromeOptions'], undefined);
});

test('the web context per browser', () => {
	assert.equal(pickContext(['NATIVE_APP', 'CHROMIUM'], { serial: 's', driving: 'chromedriver', app: APPS.chrome }), 'CHROMIUM');
	assert.equal(pickContext(['NATIVE_APP', 'WEBVIEW_it.mybicocca.compat'], { serial: 's', driving: 'chromedriver' }), 'WEBVIEW_it.mybicocca.compat');
	assert.equal(pickContext(['NATIVE_APP'], { serial: 's', driving: 'chromedriver', app: APPS.chrome }), null);
});

test("Opera's DevTools socket is found in /proc/net/unix", () => {
	const unix = `Num       RefCount Protocol Flags    Type St Inode Path
0000000000000000: 00000002 00000000 00010000 0001 01 12345 @webview_devtools_remote_4321
0000000000000000: 00000002 00000000 00010000 0001 01 12346 @com.opera.browser.devtools_devtools_remote
0000000000000000: 00000002 00000000 00010000 0001 01 12347 @chrome_devtools_remote`;
	assert.equal(socketFrom(unix, ['com.opera.browser']), 'com.opera.browser.devtools_devtools_remote');
	assert.equal(socketFrom('@webview_devtools_remote_1\n@chrome_devtools_remote'), undefined);
	// The name Opera's own documentation gives, and a tethering socket, which is no DevTools server.
	assert.equal(socketFrom('@chrome_devtools_tethering_1_9222\n@com.opera.browser.devtools', ['com.opera.browser']), 'com.opera.browser.devtools');
	assert.equal(socketFrom('@com.opera.browser.devtools'), undefined);
});

test('Opera reads its own command-line file, which opens its DevTools socket', () => {
	assert.equal(APPS.opera.flagsFile, 'opera-browser-command-line');
	assert.ok(chromiumFlags('opera').includes('--enable-remote-debugging'));
	assert.ok(!chromiumFlags('chrome').includes('--enable-remote-debugging'));
	// A release that names its socket as Chromium does gets Appium's web context.
	assert.equal(pickContext(['NATIVE_APP', 'WEBVIEW_opera'], { serial: 's', driving: 'chromedriver', app: APPS.opera, socket: 'opera_devtools_remote' }), 'WEBVIEW_opera');
});

test("Opera's own socket, as /proc/net/unix lists it, reaches chromedriver by name", () => {
	// CI run 50856409011: Opera 105 opened `@com.opera.browser.devtools`, which Appium does not list.
	const unix = `Num       RefCount Protocol Flags    Type St Inode Path
0000000000000000: 00000002 00000000 00010000 0001 01 12345 @webview_devtools_remote_4321
0000000000000000: 00000002 00000000 00010000 0001 01 12346 @com.opera.browser.devtools
0000000000000000: 00000002 00000000 00010000 0001 01 12347 @chrome_devtools_remote`;
	const socket = socketFrom(unix, [APPS.opera.package]);
	assert.ok(socket && !appiumListsSocket(socket), 'a socket Appium does not list');
	const options = chromedriverCapabilities({ serial: 'emulator-5556', app: APPS.opera, socket })['goog:chromeOptions'] as Record<string, unknown>;
	// chromedriver takes the abstract name without `@`, and Opera's package and this emulator, not Chrome's or the first device.
	assert.equal(options.androidDeviceSocket, 'com.opera.browser.devtools');
	assert.equal(options.androidPackage, 'com.opera.browser');
	assert.equal(options.androidDeviceSerial, 'emulator-5556');
	// The browser the intent started, with its flags file read: chromedriver must not start it again.
	assert.equal(options.androidUseRunningApp, true);
	// chromedriver keeps a given socket for a package it does not know only with an exec name of
	// letters; without one it looked for a WebView's socket (CI run 50965071702).
	assert.match(String(options.androidExecName), /^[A-Za-z]+$/);
});

test("chromedriver for the Chromium milestone the socket's /json/version names, from releases.lock.json", () => {
	const lock = readLock();
	const pinned = Number(Object.keys(lock.linux?.chromedriver ?? {})[0]);
	// An embedder names itself in `Browser` (Opera: `OPR/…`); its engine is the user agent's `Chrome/N`.
	const version = { Browser: 'OPR/105.1.5290.92006', 'User-Agent': `Mozilla/5.0 (Linux; Android 11) Chrome/${pinned}.0.0.0 Mobile Safari/537.36 OPR/105.1.5290.92006` };
	const milestone = chromiumMilestone(version);
	assert.equal(milestone, pinned);
	const driver = resolveChromedriver(lock, milestone!);
	assert.ok('buildId' in driver && driver.buildId.startsWith(`${pinned}.`), `the driver of Chromium ${pinned}`);
	// A milestone not pinned fails naming the command that pins it, not with some other driver.
	assert.throws(() => resolveChromedriver(lock, 105), /node src\/cli\/lock\.ts chromedriver:105/);
	assert.equal(chromiumMilestone({ Browser: 'OPR/105.1' }), undefined);
});

test('which DevTools sockets Appium offers a context for', () => {
	assert.equal(appiumListsSocket('chrome_devtools_remote'), true);
	assert.equal(appiumListsSocket('opera_devtools_remote'), true);
	assert.equal(appiumListsSocket('com.opera.browser_devtools_remote'), true);
	assert.equal(appiumListsSocket('webview_devtools_remote_4321'), true);
	assert.equal(appiumListsSocket('com.opera.browser.devtools'), false);
	assert.equal(appiumListsSocket('stetho_devtools_remote'), false);
	const unix = `0000: 00000002 00000000 00010000 0001 01 12345 @webview_devtools_remote_4321
0000: 00000002 00000000 00010000 0001 01 12346 @chrome_devtools_remote
0000: 00000002 00000000 00010000 0001 01 12347 @chrome_devtools_remote
0000: 00000002 00000000 00010000 0001 01 12348 @jdwp-control`;
	assert.deepEqual(devtoolsSockets(unix), ['webview_devtools_remote_4321', 'chrome_devtools_remote']);
});

test("a socket's targets, told by type and address for chromedriver's error", () => {
	assert.equal(targetsText([]), 'no targets');
	assert.equal(
		targetsText([
			{ type: 'other', url: 'opera://startpage' },
			{ type: 'page', url: `http://127.0.0.1:8080/__ci/blank?${'x'.repeat(120)}` },
			{ type: 'service_worker' }
		]),
		`other opera://startpage, page http://127.0.0.1:8080/__ci/blank?${'x'.repeat(67)}…, service_worker`
	);
	assert.equal(targetsText({ error: 'timeout' }), 'not a list: {"error":"timeout"}');
});

test('Chrome 138 on Android 9: the pinned chromedriver, with the build check off', () => {
	const caps = appiumCapabilities({
		serial: 's',
		driving: 'chromedriver',
		app: APPS.chrome,
		chromedriverDir: '/cache/cd',
		chromedriver: { executable: '/cache/cd136/chromedriver', disableBuildCheck: true }
	});
	assert.equal(caps['appium:chromedriverExecutable'], '/cache/cd136/chromedriver');
	assert.equal(caps['appium:chromedriverDisableBuildCheck'], true);
	assert.equal(caps['appium:chromedriverExecutableDir'], undefined, 'Appium would pick its own driver from the folder');
});

test('geckodriver: androidPackage, the serial, the prefs, the onboarding skipped', () => {
	const caps = geckoCapabilities({ serial: 'emulator-5554', package: 'org.mozilla.firefox', major: 162 });
	const options = caps['moz:firefoxOptions'] as Record<string, unknown>;
	assert.equal(caps.browserName, 'firefox');
	assert.equal(options.androidPackage, 'org.mozilla.firefox');
	assert.equal(options.androidDeviceSerial, 'emulator-5554');
	// The profile under /data/local/tmp: on the sdcard adbd's fchown of it fails from Android 11.
	assert.deepEqual(geckodriverArgs(4444).slice(-2), ['--android-storage', 'internal']);
	assert.deepEqual(options.prefs, FIREFOX_PREFS);
	assert.deepEqual(options.androidIntentArguments, [
		'-a', 'android.intent.action.VIEW', '-d', 'about:blank', '--ez', 'automationtest', 'true', '--ez', 'performancetest', 'true'
	]);
	// BiDi from 128; before, classic WebDriver (115 and 122 failed WebdriverIO's BiDi navigation waits).
	assert.equal(caps['wdio:enforceWebDriverClassic'], undefined);
	for (const major of [115, 122]) assert.equal(geckoCapabilities({ serial: 'e', package: 'p', major })['wdio:enforceWebDriverClassic'], true);
});

test('Firefox keeps the probe until the prototype proves geckodriver', () => {
	const firefox = target({ browser: 'firefox', image: 'google_apis', browserVersion: '115', api: '31' });
	assert.equal(driving(firefox, {}), 'probe');
	assert.equal(driving(target({ browser: 'customtabs', host: 'firefox' }), {}), 'probe');
	assert.equal(driving(firefox, { MYBICOCCA_DRIVERS: 'firefox' }), 'geckodriver');
	for (const browser of ['chrome', 'opera'] as const) assert.equal(driving(target({ browser }), {}), 'chromedriver');
	assert.equal(driving(target({ browser: 'webview', browserVersion: '158' }), {}), 'chromedriver');
	assert.equal(driving(target({ browser: 'customtabs', host: 'chrome' }), {}), 'chromedriver');
});

test("the API 28 image's Chrome 69 is driven by nothing, and runs only the notice's areas", () => {
	const image = target({ browser: 'chrome', chrome: 'image', image: 'playstore', api: '28' });
	assert.equal(driving(image, {}), 'native');
	assert.deepEqual(
		suiteFiles(image).map((f) => basename(f, '.ts')),
		['start', 'unsupported', 'popups']
	);
	// A Chrome at or above the app's oldest runs everything, however it came on the phone.
	const pinned = target({ browser: 'chrome', chrome: 'pinned', image: 'playstore', api: '28' });
	assert.equal(driving(pinned, {}), 'chromedriver');
	assert.equal(suiteFiles(pinned).length, AREAS.length);
	assert.ok(Number.parseInt(IMAGE_CHROME['28'], 10) < lowest.chrome, 'the image declares a Chrome older than the app supports');
});

test('Chromium flags and their command-line file', () => {
	const chrome = chromiumFlags('chrome');
	assert.ok(chrome.includes('--disable-fre'));
	assert.ok(chrome.includes('--disable-features=Translate,TranslateTrigger'));
	// Chrome 138's bottom address bar was a field trial's: on by flag, for Chrome alone.
	assert.ok(chrome.includes('--enable-features=AndroidBottomToolbar'));
	assert.ok(!chromiumFlags('opera').some((f) => f.startsWith('--enable-features')));
	assert.equal(commandLine(['--a', '--b=x y']), '_ --a --b="x y"\n');
});

test('the GeckoView config file', () => {
	const yaml = geckoConfig({ 'a.b': true, 'c.d': 'it', 'e.f': 3 });
	assert.equal(yaml.split('\n').slice(1).join('\n'), 'prefs:\n  "a.b": true\n  "c.d": "it"\n  "e.f": 3\n');
});

test('TestDPC policies: the command, and reading back what took', () => {
	const command = restrictionsCommand('com.android.chrome', { TranslateEnabled: 'false', BrowserSignin: '0' });
	// TestDPC's own arguments: `testDpc` puts the `dumpsys activity service` in front.
	assert.deepEqual(command, ['set-app-restrictions', 'com.android.chrome', 'TranslateEnabled=false', 'BrowserSignin=0']);
	const held = '2 app restrictionsDevicePolicyManager for com.android.chrome\n  TranslateEnabled = false\n  BrowserSignin = 0\n';
	assert.deepEqual(missingPolicies(held, { TranslateEnabled: 'false', BrowserSignin: '0' }), []);
	assert.deepEqual(missingPolicies('No app restrictions', { TranslateEnabled: 'false' }), ['TranslateEnabled']);
});

test("TestDPC as device owner, read from the device policy dump (Android 9's dpm has no list-owners)", () => {
	// Android 9's `dumpsys device_policy`, cut down, after a first provisioning.
	const owned = 'Current Device Policy Manager state:\n  Device Owner: \n    admin=ComponentInfo{com.afwsamples.testdpc/com.afwsamples.testdpc.DeviceAdminReceiver}\n    name=\n';
	assert.equal(ownerIn(owned), true);
	assert.equal(ownerIn('Current Device Policy Manager state:\n  Enabled Device Admins (User 0, provisioningState: 0):\n'), false);
	assert.equal(ownerIn(owned.replace('com.afwsamples.testdpc/', 'com.example.dpc/')), false);
});

test('TestDPC policies: a dump before its DeviceAdminService runs never reached it', () => {
	// API 33's dump right after `dpm set-device-owner` (CI run 50828125237).
	assert.equal(reachedTestDpc('SERVICE com.afwsamples.testdpc/.DeviceAdminService 5539bc0 pid=(not running)\n'), false);
	const answer = 'SERVICE com.afwsamples.testdpc/.DeviceAdminService ed3ebba pid=5828 user=0\n  Client:\n    Set 8 app restrictions for com.android.chrome\n';
	assert.equal(reachedTestDpc(answer), true);
	assert.equal(restrictionsSet(answer, 'com.android.chrome'), true);
	assert.equal(restrictionsSet(answer, 'com.opera.browser'), false);
	assert.equal(restrictionsSet(answer.replace('Set 8', 'Set 7'), 'com.android.chrome'), false);
	assert.equal(restrictionsSet('    Error setting app restrictions for com.android.chrome', 'com.android.chrome'), false);
});

test("android-emulator-runner's inputs per target", () => {
	const inputs = runnerInputs(
		target({ api: '30', image: 'google_apis', device: 'pixel_fold', family: 'foldable', screens: [{ text: 1, dark: false, turned: false, posture: 'open' }] })
	);
	assert.equal(inputs['api-level'], '30');
	assert.equal(inputs.target, 'google_apis');
	assert.equal(inputs.profile, 'pixel_fold');
	assert.equal(inputs['disable-animations'], 'false');
	assert.equal(inputs['ram-size'], '4096M');
	assert.match(inputs['emulator-options'], /-no-snapshot\b/);
	assert.equal(runnerInputs(target({})).target, 'google_apis_playstore');
	assert.equal(systemImage(target({ api: '36' })), 'system-images;android-36;google_apis_playstore;x86_64');
});

test("Chrome's own list of its preferences: the policies it applies are managed there", () => {
	assert.deepEqual(Object.keys(POLICY_PREFS), Object.keys(CHROMIUM_POLICIES), 'every policy has its preference');
	const two = { PasswordManagerEnabled: 'credentials_enable_service', AutofillAddressEnabled: 'autofill.profile_enabled', TranslateEnabled: 'translate.enabled' };
	// As Chrome 138 on Android 9 shows it.
	const text = (address: string) =>
		`\n{ "autofill": { "profile_enabled": { "metadata": [ "${address}" ], "value": false } }, "credentials_enable_service": { "metadata": [ "managed" ], "value": false }, "translate": { "enabled": { "metadata": [ "default", "user_modifiable" ], "value": true } } }\n`;
	assert.deepEqual(policiesNotApplied(text('managed'), two), ['TranslateEnabled']);
	assert.deepEqual(policiesNotApplied(text('user_controlled'), two), ['AutofillAddressEnabled', 'TranslateEnabled']);
	assert.deepEqual(policiesNotApplied('{}', two), Object.keys(two));
});

test('the app that opened a Custom Tab is stopped before its browser, which it would start again on its old page', () => {
	assert.deepEqual(toStop({ browser: 'customtabs' }, 'com.android.chrome'), ['it.mybicocca.compat', 'com.android.chrome']);
	assert.deepEqual(toStop({ browser: 'chrome' }, 'com.android.chrome'), ['com.android.chrome']);
	assert.deepEqual(toStop({ browser: 'webview' }, 'it.mybicocca.compat'), ['it.mybicocca.compat']);
});
