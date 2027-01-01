import assert from 'node:assert/strict';
import { test } from 'node:test';
import { messageOf } from '../../errors.ts';
import { FIREFOX_CURRENT } from '../../config/pins.ts';
import { CheckedTarget } from '../../config/schema.ts';
import type { AndroidTarget } from './browsers.ts';
import { targets } from '../../config/matrix.ts';
import {
	CHROMEDRIVER_FOR_CHROME_138,
	CHROME_LAST_ON_28,
	CHROME_STABLE,
	FIREFOX,
	FIREFOX_PROTOTYPE,
	OPERA,
	WEBVIEW,
	allPins,
	apiLevel,
	chromeFor,
	chromedriverPinFor,
	firefoxFor,
	pinsFor,
	webviewFor
} from './pins.ts';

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

test('every pin has a file of its own, and no two the same hash', () => {
	const pins = allPins();
	assert.ok(pins.some((p) => p === WEBVIEW['158'].alternative), 'the WebView of the other signature is checked too');
	assert.equal(new Set(pins.map((p) => p.file)).size, pins.length, 'file names collide');
	assert.equal(new Set(pins.map((p) => p.sha256)).size, pins.length, 'two files share a hash');
});

test('Firefox by major release, the target\'s browserVersion', () => {
	for (const [major, pin] of Object.entries(FIREFOX)) {
		assert.equal(firefoxFor(major), pin);
		assert.ok(pin.version.startsWith(`${major}.`), pin.what);
		assert.ok(pin.source.kind === 'direct' && pin.source.url.includes(`fenix-${pin.version}.`), pin.what);
	}
	assert.throws(() => firefoxFor('99'), /No pinned Firefox 99/);
	assert.throws(() => firefoxFor(undefined), /major version/);
	for (const major of FIREFOX_PROTOTYPE) assert.ok(FIREFOX[major]);
});


test('Chrome: the stable one, and 138 on Android 9', () => {
	assert.equal(chromeFor(28), CHROME_LAST_ON_28);
	assert.equal(chromeFor(29), CHROME_STABLE);
	assert.equal(CHROME_LAST_ON_28.version.split('.')[0], '138');
	assert.equal(apiLevel('37.0'), 37);
});

test('chromedriver 150 for Chrome 138 on Android 9, where 137 to 139 find no installed browser', () => {
	assert.equal(chromedriverPinFor(target({ chrome: 'pinned', api: '28' })), CHROMEDRIVER_FOR_CHROME_138);
	assert.equal(chromedriverPinFor(target({ browser: 'customtabs', host: 'chrome', api: '28' })), CHROMEDRIVER_FOR_CHROME_138);
	assert.equal(chromedriverPinFor(target({ chrome: 'image', api: '28' })), undefined);
	assert.equal(chromedriverPinFor(target({ chrome: 'pinned', api: '29' })), undefined);
	assert.equal(CHROMEDRIVER_FOR_CHROME_138.version.split('.')[0], '150');
	assert.ok(CHROMEDRIVER_FOR_CHROME_138.url.startsWith('https://storage.googleapis.com/chrome-for-testing-public/150.'));
	assert.equal(CHROMEDRIVER_FOR_CHROME_138.disableBuildCheck, true);
});

test('what each target installs', () => {
	assert.deepEqual(pinsFor(target({ chrome: 'image' })), []);
	assert.deepEqual(pinsFor(target({ chrome: 'pinned' })), [CHROME_STABLE]);
	assert.deepEqual(pinsFor(target({ chrome: 'pinned', api: '28' })), [CHROME_LAST_ON_28]);
	assert.deepEqual(pinsFor(target({ browser: 'firefox', api: '32', image: 'google_apis', browserVersion: '122' })).map((p) => p.version), ['122.1.0']);
	assert.deepEqual(pinsFor(target({ browser: 'opera' })), [OPERA]);
	assert.deepEqual(pinsFor(target({ browser: 'customtabs', host: 'chrome' })), [CHROME_STABLE]);
	assert.deepEqual(pinsFor(target({ browser: 'customtabs', host: 'firefox', api: '33' })), [FIREFOX[FIREFOX_CURRENT]]);
	assert.deepEqual(pinsFor(target({ browser: 'webview', browserVersion: '158' })), [WEBVIEW['158']]);
	assert.equal(webviewFor('158'), WEBVIEW['158']);
	assert.throws(() => webviewFor('1'), /No pinned WebView 1/);
});

test('a pin below its lowest API level is refused before anything downloads', () => {
	assert.throws(() => pinsFor(target({ browser: 'webview', api: '31', browserVersion: '158' })), /needs API 32/);
});

test('every target of the matrix installs its pinned browser', () => {
	const wrong = targets.flatMap((t) => {
		if (t.kind !== 'android') return [];
		try {
			const pins = pinsFor(t);
			if (!pins.length && (t.browser !== 'chrome' || t.chrome === 'pinned')) return [`${t.id}: nothing to install`];
			const major = pins.at(-1)?.version.split('.')[0];
			return t.browserVersion && major !== t.browserVersion ? [`${t.id}: ${major} for ${t.browserVersion}`] : [];
		} catch (error) {
			return [`${t.id}: ${messageOf(error)}`];
		}
	});
	assert.deepEqual(wrong, []);
});
