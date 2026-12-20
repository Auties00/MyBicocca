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
	geckodriverFor,
	type AndroidTarget
} from './browsers.ts';
import { appiumCapabilities, geckoCapabilities, pickContext, socketFrom } from './capabilities.ts';
import { runnerInputs, systemImage } from './emulator.ts';
import { missingPolicies, restrictionsCommand } from './policies.ts';

/** A target as the matrix would write it: checked by the schema, so tests use valid values only. */
const target = (fields: Partial<AndroidTarget>): AndroidTarget =>
	CheckedTarget.parse({
		kind: 'android',
		runner: 'ubuntu-latest',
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

test("Samsung Internet: browsertime's exec name and socket", () => {
	const caps = appiumCapabilities({ serial: 's', driving: 'chromedriver', app: APPS.samsung });
	assert.deepEqual(caps['appium:chromeOptions'], {
		androidPackage: 'com.sec.android.app.sbrowser',
		androidUseRunningApp: true,
		androidExecName: 'terrace',
		androidDeviceSocket: 'Terrace_devtools_remote'
	});
	assert.equal(APPS.samsung.activity, '.SBrowserLauncherActivity');
	assert.equal(APPS.samsung.flagsFile, 'terrace-command-line');
});

test('Edge and Opera; the WebView app; probe sessions stay native', () => {
	const edge = appiumCapabilities({ serial: 's', driving: 'chromedriver', app: APPS.edge });
	assert.equal((edge['appium:chromeOptions'] as Record<string, unknown>).androidPackage, 'com.microsoft.emmx');
	assert.equal(APPS.edge.flagsFile, 'chrome-command-line');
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
	assert.equal(pickContext(['NATIVE_APP', 'WEBVIEW_Terrace'], { serial: 's', driving: 'chromedriver', app: APPS.samsung }), 'WEBVIEW_Terrace');
	assert.equal(pickContext(['NATIVE_APP', 'WEBVIEW_it.mybicocca.compat'], { serial: 's', driving: 'chromedriver' }), 'WEBVIEW_it.mybicocca.compat');
	assert.equal(pickContext(['NATIVE_APP'], { serial: 's', driving: 'chromedriver', app: APPS.edge }), null);
});

test("Opera's DevTools socket is found in /proc/net/unix", () => {
	const unix = `Num       RefCount Protocol Flags    Type St Inode Path
0000000000000000: 00000002 00000000 00010000 0001 01 12345 @webview_devtools_remote_4321
0000000000000000: 00000002 00000000 00010000 0001 01 12346 @com.opera.browser.devtools_devtools_remote
0000000000000000: 00000002 00000000 00010000 0001 01 12347 @chrome_devtools_remote`;
	assert.equal(socketFrom(unix, ['com.opera.browser']), 'com.opera.browser.devtools_devtools_remote');
	assert.equal(socketFrom('@webview_devtools_remote_1\n@chrome_devtools_remote'), undefined);
});

test('geckodriver: androidPackage, the serial, the prefs, the onboarding skipped', () => {
	const caps = geckoCapabilities({ serial: 'emulator-5554', package: 'org.mozilla.firefox' });
	const options = caps['moz:firefoxOptions'] as Record<string, unknown>;
	assert.equal(caps.browserName, 'firefox');
	assert.equal(options.androidPackage, 'org.mozilla.firefox');
	assert.equal(options.androidDeviceSerial, 'emulator-5554');
	assert.deepEqual(options.prefs, FIREFOX_PREFS);
	assert.deepEqual(options.androidIntentArguments, [
		'-a', 'android.intent.action.VIEW', '-d', 'about:blank', '--ez', 'automationtest', 'true', '--ez', 'performancetest', 'true'
	]);
	assert.equal(geckodriverFor('115.2.1'), '0.35.0');
	assert.equal(geckodriverFor('127.0'), '0.35.0');
	assert.equal(geckodriverFor('128.0.3'), '0.37.1');
});

test('Firefox and Samsung keep the probe until the prototype proves their drivers', () => {
	const firefox = target({ browser: 'firefox', image: 'google_apis', browserVersion: '115', api: '31' });
	const samsung = target({ browser: 'samsung', image: 'google_apis', browserVersion: '31', api: '30' });
	assert.equal(driving(firefox, {}), 'probe');
	assert.equal(driving(samsung, {}), 'probe');
	assert.equal(driving(target({ browser: 'customtabs', host: 'firefox' }), {}), 'probe');
	assert.equal(driving(firefox, { MYBICOCCA_DRIVERS: 'firefox' }), 'geckodriver');
	assert.equal(driving(samsung, { MYBICOCCA_DRIVERS: 'firefox, samsung' }), 'chromedriver');
	for (const browser of ['chrome', 'edge', 'opera'] as const) assert.equal(driving(target({ browser }), {}), 'chromedriver');
	assert.equal(driving(target({ browser: 'webview', browserVersion: '158' }), {}), 'chromedriver');
	assert.equal(driving(target({ browser: 'customtabs', host: 'edge' }), {}), 'chromedriver');
});

test('Chromium flags and their command-line file', () => {
	const chrome = chromiumFlags('chrome');
	assert.ok(chrome.includes('--disable-fre'));
	assert.ok(chrome.includes('--disable-features=Translate,TranslateTrigger'));
	assert.ok(chromiumFlags('samsung').includes('--disable-help-ux'));
	assert.ok(!chrome.includes('--disable-help-ux'));
	assert.match(chromiumFlags('edge').find((f) => f.startsWith('--disable-features'))!, /msShoppingTrigger/);
	assert.equal(commandLine(['--a', '--b=x y']), '_ --a --b="x y"\n');
});

test('the GeckoView config file', () => {
	const yaml = geckoConfig({ 'a.b': true, 'c.d': 'it', 'e.f': 3 });
	assert.equal(yaml.split('\n').slice(1).join('\n'), 'prefs:\n  "a.b": true\n  "c.d": "it"\n  "e.f": 3\n');
});

test('TestDPC policies: the command, and reading back what took', () => {
	const command = restrictionsCommand('com.android.chrome', { TranslateEnabled: 'false', BrowserSignin: '0' });
	assert.deepEqual(command.slice(-3), ['com.android.chrome', 'TranslateEnabled=false', 'BrowserSignin=0']);
	const held = '2 app restrictionsDevicePolicyManager for com.android.chrome\n  TranslateEnabled = false\n  BrowserSignin = 0\n';
	assert.deepEqual(missingPolicies(held, { TranslateEnabled: 'false', BrowserSignin: '0' }), []);
	assert.deepEqual(missingPolicies('No app restrictions', { TranslateEnabled: 'false' }), ['TranslateEnabled']);
});

test("android-emulator-runner's inputs per target", () => {
	const inputs = runnerInputs(
		target({ api: '30', image: 'google_apis', device: 'pixel_fold', family: 'foldable', screens: [{ text: 1, dark: false, turned: false, posture: 'open' }] })
	);
	assert.equal(inputs['api-level'], '30');
	assert.equal(inputs.target, 'google_apis');
	assert.equal(inputs.profile, 'pixel_fold');
	assert.equal(inputs['disable-animations'], 'false');
	assert.match(inputs['emulator-options'], /-no-snapshot\b/);
	assert.equal(runnerInputs(target({})).target, 'google_apis_playstore');
	assert.equal(systemImage(target({ api: '36' })), 'system-images;android-36;google_apis_playstore;x86_64');
});
