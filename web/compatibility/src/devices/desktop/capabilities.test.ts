import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	capabilities,
	chromiumArgs,
	engineOf,
	geckodriverAllowsSystemAccess,
	geckodriverVersionIn,
	type LaunchPlan
} from './capabilities.ts';
import { usesBidi } from '../bidi.ts';
import { effectiveFontSize } from './prefs.ts';

const base: LaunchPlan = {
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
	system: 'linux'
};

describe('capabilities', () => {
	it('knows each browser’s engine and protocol', () => {
		assert.equal(engineOf('brave'), 'chromium');
		assert.equal(engineOf('msedge'), 'chromium');
		assert.equal(engineOf('safari'), 'safari');
		assert.throws(() => engineOf('webview'));
		assert.equal(usesBidi('firefox'), true);
		assert.equal(usesBidi('firefox', 127), false);
		assert.equal(usesBidi('firefox', 128), true);
		assert.equal(usesBidi('chromium', 140), false);
		assert.equal(usesBidi('safari'), false);
	});

	it('starts the system’s Chrome classic, with prefs, language and profile', () => {
		const caps = capabilities(base) as Record<string, any>;
		assert.equal(caps.browserName, 'chrome');
		assert.equal(caps['wdio:enforceWebDriverClassic'], true);
		assert.equal(caps.pageLoadStrategy, 'eager');
		assert.equal(caps.unhandledPromptBehavior, 'ignore');
		const options = caps['goog:chromeOptions'];
		assert.equal(options.binary, undefined);
		assert.deepEqual(options.excludeSwitches, ['enable-automation']);
		assert.ok(options.args.includes('--lang=it'));
		assert.ok(options.args.includes('--user-data-dir=/tmp/profile'));
		assert.ok(!options.args.some((a: string) => a.startsWith('--headless')));
		assert.ok(!options.args.includes('--no-sandbox'), 'the system’s own build keeps its sandbox');
		assert.equal(options.prefs.credentials_enable_service, false);
		assert.equal(options.prefs['webkit.webprefs.default_font_size'], 16);
		assert.equal(caps['wdio:chromedriverOptions'], undefined);
	});

	it('starts an old Chromium snapshot with its own driver, without the sandbox, in the old headless mode', () => {
		const caps = capabilities({
			...base,
			major: 91,
			binary: '/c/chrome',
			driver: '/c/chromedriver',
			headless: true
		}) as Record<string, any>;
		const args: string[] = caps['goog:chromeOptions'].args;
		assert.equal(caps['goog:chromeOptions'].binary, '/c/chrome');
		assert.deepEqual(caps['wdio:chromedriverOptions'], { binary: '/c/chromedriver' });
		assert.ok(args.includes('--headless') && !args.includes('--headless=new'));
		assert.ok(args.includes('--no-sandbox'));
	});

	it('scales, sizes text and opens app windows', () => {
		const args = chromiumArgs({ ...base, scale: 1.25, app: 'http://127.0.0.1/x', headless: true });
		assert.ok(args.includes('--force-device-scale-factor=1.25'));
		// Windows at the target's scaling already: the display gives it, forcing it again would not.
		assert.ok(!chromiumArgs({ ...base, scale: 1.25, systemScale: 1.25 }).some((a) => a.startsWith('--force-device-scale-factor')));
		assert.ok(chromiumArgs({ ...base, scale: 1.5, systemScale: 1.25 }).includes('--force-device-scale-factor=1.5'));
		assert.ok(args.includes('--app=http://127.0.0.1/x'));
		assert.ok(args.includes('--headless=new'));
		const caps = capabilities({
			...base,
			fontSize: 20,
			textScale: 1.3,
			minimumFontSize: 12
		}) as Record<string, any>;
		const prefs = caps['goog:chromeOptions'].prefs;
		assert.equal(prefs['webkit.webprefs.default_font_size'], 26);
		assert.equal(effectiveFontSize({ fontSize: 20, textScale: 1.3 }), 26);
		assert.equal(prefs['webkit.webprefs.default_fixed_font_size'], 21);
		assert.equal(prefs['webkit.webprefs.minimum_font_size'], 12);
		const none = capabilities(base) as Record<string, any>;
		assert.equal(
			none['goog:chromeOptions'].prefs['webkit.webprefs.minimum_font_size'],
			0,
			'written, to reset a kept profile'
		);
	});

	it('starts Edge with its driver, or the driver version a Beta needs', () => {
		const pinned = capabilities({
			...base,
			browser: 'msedge',
			binary: '/e/msedge',
			driver: '/e/msedgedriver'
		}) as Record<string, any>;
		assert.equal(pinned.browserName, 'MicrosoftEdge');
		assert.equal(pinned['ms:edgeOptions'].binary, '/e/msedge');
		assert.deepEqual(pinned['wdio:edgedriverOptions'], { binary: '/e/msedgedriver' });
		const beta = capabilities({
			...base,
			browser: 'msedge',
			channel: 'beta',
			binary: '/e/beta',
			driverVersion: '160.0.1'
		}) as Record<string, any>;
		assert.deepEqual(beta['wdio:edgedriverOptions'], { edgeDriverVersion: '160.0.1' });
		const image = capabilities({ ...base, browser: 'msedge', remote: true }) as Record<string, any>;
		assert.equal(image['wdio:edgedriverOptions'], undefined, 'the image carries its driver');
	});

	it('starts Chrome Beta through WebdriverIO, and Brave as Chrome with its binary', () => {
		const beta = capabilities({ ...base, channel: 'beta' }) as Record<string, any>;
		assert.equal(beta.browserVersion, 'beta');
		const brave = capabilities({
			...base,
			browser: 'brave',
			binary: '/usr/bin/brave-browser',
			driver: '/d/chromedriver',
			major: 138
		}) as Record<string, any>;
		assert.equal(brave.browserName, 'chrome');
		assert.equal(brave['goog:chromeOptions'].binary, '/usr/bin/brave-browser');
	});

	it('starts Firefox with BiDi from 128, prefs for settings, and its time zone', () => {
		const plan: LaunchPlan = {
			...base,
			browser: 'firefox',
			scale: 1.5,
			prefSettings: {
				colorScheme: 'dark',
				reducedMotion: true,
				forcedColors: false,
				pointer: 'coarse'
			},
			timeZone: 'Asia/Tokyo',
			headless: true
		};
		const current = capabilities(plan) as Record<string, any>;
		assert.equal(current.browserName, 'firefox');
		assert.equal(current['wdio:enforceWebDriverClassic'], undefined, 'BiDi');
		const options = current['moz:firefoxOptions'];
		assert.deepEqual(options.args.slice(0, 2), ['-profile', '/tmp/profile']);
		assert.ok(options.args.includes('-headless'));
		assert.equal(options.prefs['layout.css.prefers-color-scheme.content-override'], 0);
		assert.equal(options.prefs['ui.prefersReducedMotion'], 1);
		assert.equal(options.prefs['ui.primaryPointerCapabilities'], 1);
		assert.equal(options.prefs['layout.css.devPixelsPerPx'], '1.5');
		const usual = capabilities({ ...plan, scale: 1 }) as Record<string, any>;
		assert.equal(usual['moz:firefoxOptions'].prefs['layout.css.devPixelsPerPx'], '-1.0', 'not what the profile kept');
		assert.equal(options.prefs['signon.rememberSignons'], false);
		assert.deepEqual(options.env, { TZ: 'Asia/Tokyo' });
		const old = capabilities({
			...plan,
			major: 115,
			binary: '/f/firefox',
			driver: '/f/geckodriver',
			geckodriver: '0.35.0'
		}) as Record<string, any>;
		assert.equal(old['wdio:enforceWebDriverClassic'], true);
		assert.equal(old['moz:firefoxOptions'].binary, '/f/firefox');
		assert.deepEqual(
			old['wdio:geckodriverOptions'],
			{ binary: '/f/geckodriver' },
			'geckodriver 0.35 has no --allow-system-access'
		);
		assert.deepEqual(current['wdio:geckodriverOptions'], { allowSystemAccess: true });
	});

	it('starts Safari classic', () => {
		const safari = capabilities({
			...base,
			browser: 'safari',
			system: 'darwin',
			remote: true
		}) as Record<string, any>;
		assert.equal(safari.browserName, 'safari');
		assert.equal(safari['wdio:enforceWebDriverClassic'], true);
	});

	it('asks geckodriver for the chrome context only where it knows the switch (0.36 on)', () => {
		assert.equal(geckodriverAllowsSystemAccess(undefined), true, 'the newest, fetched');
		assert.equal(geckodriverAllowsSystemAccess('0.35.0'), false);
		assert.equal(geckodriverAllowsSystemAccess('0.36.0'), true);
		assert.equal(geckodriverAllowsSystemAccess('0.37.1'), true);
		assert.equal(geckodriverAllowsSystemAccess('1.0.0'), true);
		assert.equal(
			geckodriverVersionIn('geckodriver 0.35.0 (9f0a0036bea4 2024-08-03 07:11 +0000)\n'),
			'0.35.0'
		);
		const old = capabilities({
			...base,
			browser: 'firefox',
			driver: '/f/gd',
			geckodriver: '0.35.0'
		}) as Record<string, any>;
		assert.deepEqual(old['wdio:geckodriverOptions'], { binary: '/f/gd' });
		const current = capabilities({
			...base,
			browser: 'firefox',
			driver: '/f/gd',
			geckodriver: '0.37.1'
		}) as Record<string, any>;
		assert.deepEqual(current['wdio:geckodriverOptions'], {
			binary: '/f/gd',
			allowSystemAccess: true
		});
	});
});
