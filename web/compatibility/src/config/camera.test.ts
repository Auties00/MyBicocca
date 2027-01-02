import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHROMIUM_CAMERA_SWITCHES, FIREFOX_CAMERA_PREFS, madeUpCamera } from './camera.ts';
import { targets } from './matrix.ts';
import { provider } from './runners.ts';
import { capabilities, type LaunchPlan } from '../devices/desktop/capabilities.ts';
import { chromiumFlags, firefoxPrefs } from '../devices/android/browsers.ts';
import { geckoCapabilities } from '../devices/android/capabilities.ts';

const engineOf = (t: (typeof targets)[number]) =>
	t.kind === 'ios' || t.browser === 'safari' ? 'webkit' : t.browser === 'firefox' || (t.kind === 'android' && t.browser === 'customtabs' && t.host === 'firefox') ? 'gecko' : 'chromium';

test('each engine the suite can give a camera runs targets with one and targets without', () => {
	for (const engine of ['chromium', 'gecko', 'webkit'] as const) {
		const of = targets.filter((t) => engineOf(t) === engine);
		assert.ok(of.some(madeUpCamera), `${engine}: no target with a camera, so the scanner's path is never seen`);
		assert.ok(of.some((t) => !madeUpCamera(t)), `${engine}: no target without one, so the code's field at once is never seen`);
	}
	// Safari on a Mac brings WebKit's mock devices; on iOS the simulator decides (17.5 lists one, 26.5 none).
	assert.ok(targets.filter((t) => t.kind === 'desktop' && t.browser === 'safari').every(madeUpCamera));
	assert.ok(targets.filter((t) => t.kind === 'ios').every((t) => !madeUpCamera(t)));
});

test('the camera follows the rule: Windows and macOS desktops, and Android phones in Chrome and Firefox', () => {
	for (const t of targets) {
		const want =
			t.kind === 'ios'
				? false
				: t.kind === 'android'
					? t.family !== 'tablet' && ['chrome', 'firefox'].includes(t.browser)
					: provider.system(t.runner) !== 'linux';
		assert.equal(madeUpCamera(t), want, t.id);
	}
	assert.ok(madeUpCamera(targets.find((t) => t.id === 'windows-2025-chrome')!));
	assert.ok(!madeUpCamera(targets.find((t) => t.kind === 'desktop' && provider.system(t.runner) === 'linux')!));
	assert.ok(madeUpCamera(targets.find((t) => t.kind === 'android' && t.family === 'phone' && t.browser === 'chrome')!));
	assert.ok(!madeUpCamera(targets.find((t) => t.kind === 'android' && t.family === 'tablet')!));
	// Opera does not read the suite's flags, seen on chrome://version: it runs the typed code.
	assert.ok(!madeUpCamera(targets.find((t) => t.kind === 'android' && t.family === 'phone' && t.browser === 'opera')!));
});

test("a browser with the camera gets the made-up one, and one without gets none", () => {
	const plan: LaunchPlan = {
		browser: 'chrome',
		channel: 'stable',
		headless: false,
		profile: '/tmp/profile',
		language: 'it',
		fontSize: 16,
		textScale: 1,
		minimumFontSize: 0,
		scale: 1,
		window: { width: 1280, height: 800 },
		system: 'win32'
	};
	for (const browser of ['chrome', 'msedge', 'brave', 'vivaldi', 'opera'] as const) {
		const key = browser === 'msedge' ? 'ms:edgeOptions' : 'goog:chromeOptions';
		const args = (camera: boolean) => (capabilities({ ...plan, browser, camera }) as Record<string, any>)[key].args as string[];
		for (const flag of CHROMIUM_CAMERA_SWITCHES) {
			assert.ok(args(true).includes(flag), `${browser}: ${flag}`);
			assert.ok(!args(false).includes(flag), `${browser} without a camera: ${flag}`);
		}
	}
	for (const major of [115, 140]) {
		const prefs = (camera: boolean) => (capabilities({ ...plan, browser: 'firefox', major, camera }) as Record<string, any>)['moz:firefoxOptions'].prefs;
		for (const [pref, value] of Object.entries(FIREFOX_CAMERA_PREFS)) {
			assert.equal(prefs(true)[pref], value, `Firefox ${major}: ${pref}`);
			assert.equal(prefs(false)[pref], undefined, `Firefox ${major} without a camera: ${pref}`);
		}
	}
	// Android: the command-line file, GeckoView's config and geckodriver's prefs.
	for (const flag of CHROMIUM_CAMERA_SWITCHES) {
		assert.ok(chromiumFlags('chrome', true).includes(flag));
		assert.ok(!chromiumFlags('chrome').includes(flag));
	}
	assert.equal(firefoxPrefs(true)['media.navigator.streams.fake'], true);
	assert.equal(firefoxPrefs(false)['media.navigator.streams.fake'], undefined);
	const gecko = (camera: boolean) => (geckoCapabilities({ serial: 'e', package: 'p', major: 162, camera })['moz:firefoxOptions'] as { prefs: Record<string, unknown> }).prefs;
	assert.equal(gecko(true)['media.navigator.permission.disabled'], true);
	assert.equal(gecko(false)['media.navigator.permission.disabled'], undefined);
});
