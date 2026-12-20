import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CheckedTarget } from '../../config/schema.ts';
import type { AndroidTarget } from './browsers.ts';
import { targets } from '../../config/matrix.ts';
import {
	CHROME_LAST_ON_28,
	CHROME_STABLE,
	EDGE,
	FIREFOX,
	FIREFOX_CURRENT,
	FIREFOX_PROTOTYPE,
	GECKODRIVER,
	OPERA,
	SAMSUNG,
	TESTDPC,
	WEBVIEW,
	allPins,
	apiLevel,
	chromeFor,
	firefoxFor,
	pinsFor,
	samsungFor,
	webviewFor
} from './pins.ts';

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

test('every pin has a SHA-256, a file of its own and an https source', () => {
	const pins = allPins();
	for (const pin of pins) {
		assert.match(pin.sha256, /^[0-9a-f]{64}$/, pin.what);
		const url = pin.source.kind === 'direct' ? pin.source.url : pin.source.page;
		assert.match(url, /^https:\/\//, pin.what);
		if (pin.source.kind === 'apkmirror') assert.match(url, /^https:\/\/www\.apkmirror\.com\/apk\/.+-android-apk-download\/$/, pin.what);
	}
	assert.equal(new Set(pins.map((p) => p.file)).size, pins.length, 'file names collide');
	assert.equal(new Set(pins.map((p) => p.sha256)).size, pins.length, 'two pins share a hash');
	for (const g of Object.values(GECKODRIVER)) assert.match(g.sha256, /^[0-9a-f]{64}$/);
});

test('Firefox by major release, the target\'s browserVersion', () => {
	assert.deepEqual(
		Object.entries(FIREFOX).map(([major, pin]) => [major, pin.version]),
		[
			['115', '115.2.1'],
			['122', '122.1.0'],
			['128', '128.0.3'],
			['136', '136.0.2'],
			['144', '144.0.2'],
			['152', '152.0.6'],
			['162', '162.0.1']
		]
	);
	assert.equal(firefoxFor('128').version, '128.0.3');
	assert.throws(() => firefoxFor('99'), /No pinned Firefox 99/);
	assert.throws(() => firefoxFor(undefined), /major version/);
	const source = firefoxFor('128').source;
	assert.match(source.kind === 'direct' ? source.url : '', /fenix-128\.0\.3\.multi\.android-x86_64\.apk$/);
	for (const major of FIREFOX_PROTOTYPE) assert.ok(FIREFOX[major]);
});

test('Samsung Internet by major: 16 (the oldest on Chromium 91+) and 31 (current), ARM-only', () => {
	assert.equal(samsungFor('31').version, '31.1.0.83');
	assert.equal(samsungFor('16').version, '16.0.2.19');
	assert.equal(samsungFor('31').sha256, 'fdc35e6f73ca4379d9a634f5bd67c9e8f0f6b44f505cd0f43d71628ee51090e1');
	assert.throws(() => samsungFor('20'), /No pinned Samsung Internet 20/);
	assert.equal(SAMSUNG['16'].abi, 'arm64-v8a');
	assert.equal(EDGE.abi, 'arm64-v8a');
});

test('Chrome: the stable one, and 138 on Android 9', () => {
	assert.equal(chromeFor(28), CHROME_LAST_ON_28);
	assert.equal(chromeFor(29), CHROME_STABLE);
	assert.equal(CHROME_LAST_ON_28.version.split('.')[0], '138');
	assert.equal(apiLevel('37.0'), 37);
});

test('what each target installs', () => {
	assert.deepEqual(pinsFor(target({ chrome: 'image' })), []);
	assert.deepEqual(pinsFor(target({ chrome: 'pinned' })), [CHROME_STABLE]);
	assert.deepEqual(pinsFor(target({ chrome: 'pinned', api: '28' })), [CHROME_LAST_ON_28]);
	assert.deepEqual(pinsFor(target({ browser: 'firefox', api: '32', image: 'google_apis', browserVersion: '122' })).map((p) => p.version), ['122.1.0']);
	assert.deepEqual(pinsFor(target({ browser: 'samsung', api: '30', image: 'google_apis', browserVersion: '16' })), [SAMSUNG['16']]);
	assert.deepEqual(pinsFor(target({ browser: 'edge', api: '30', image: 'google_apis' })), [EDGE]);
	assert.deepEqual(pinsFor(target({ browser: 'opera' })), [OPERA]);
	assert.deepEqual(pinsFor(target({ browser: 'customtabs', host: 'chrome' })), [CHROME_STABLE]);
	assert.deepEqual(pinsFor(target({ browser: 'customtabs', host: 'firefox', api: '33' })), [FIREFOX[FIREFOX_CURRENT]]);
	assert.deepEqual(pinsFor(target({ browser: 'webview', browserVersion: '158' })), [WEBVIEW['158']]);
	assert.equal(webviewFor('158').alternative?.sha256, '97eb2e94080b368cab29345946b87c357daa7e4ff184eb71d7d571cf8a8788f1');
	assert.throws(() => webviewFor('1'), /No pinned WebView 1/);
});

test('a pin below its lowest API level is refused before anything downloads', () => {
	assert.throws(() => pinsFor(target({ browser: 'webview', api: '31', browserVersion: '158' })), /needs API 32/);
	assert.throws(() => pinsFor(target({ browser: 'samsung', api: '29', image: 'google_apis', browserVersion: '31' })), /needs API 30/);
});

/**
 * Known gaps between the matrix and what can be pinned, each with the reason; the config module
 * fixes them (reported to the coordinator).
 */
const KNOWN: Record<string, string> = {};

for (const t of targets)
	if (t.kind === 'android')
		test(`the matrix's ${t.id} installs its pinned browser`, { todo: KNOWN[t.id] }, () => {
			const pins = pinsFor(t);
			if (t.browser !== 'chrome' || t.chrome === 'pinned') assert.ok(pins.length > 0);
			if (t.browserVersion) assert.equal(pins.at(-1)!.version.split('.')[0], t.browserVersion);
		});

test('TestDPC stays the pinned release android.sh used', () => {
	assert.equal(TESTDPC.sha256, 'aad38c1f608b1c7289405c4e866977f5d231502643ce2e2401a7c305808f9c00');
	assert.equal(TESTDPC.version, '9.0.12');
});
