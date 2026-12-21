import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FIREFOX_CURRENT } from '../../config/pins.ts';
import { CheckedTarget } from '../../config/schema.ts';
import type { AndroidTarget } from './browsers.ts';
import { targets } from '../../config/matrix.ts';
import {
	CHROMEDRIVER_FOR_CHROME_138,
	CHROME_LAST_ON_28,
	CHROME_STABLE,
	EDGE,
	FIREFOX,
	FIREFOX_PROTOTYPE,
	GECKODRIVER,
	OPERA,
	PLAY_APPS,
	PLAY_RELEASES,
	SAMSUNG,
	WEBVIEW,
	allPins,
	apiLevel,
	chromeFor,
	chromedriverPinFor,
	firefoxFor,
	majorOf,
	playFile,
	playPin,
	playReleases,
	pinsFor,
	samsungFor,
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

test('every pin has a SHA-256, a file of its own and an https source or a Play release', () => {
	const pins = allPins();
	for (const pin of pins) {
		assert.match(pin.sha256, /^[0-9a-f]{64}$/, pin.what);
		if (pin.source.kind === 'play') {
			assert.ok(pin.files?.length, pin.what);
			continue;
		}
		assert.equal(pin.files, undefined, pin.what);
		const url = pin.source.kind === 'direct' ? pin.source.url : pin.source.page;
		assert.match(url, /^https:\/\//, pin.what);
		if (pin.source.kind === 'apkmirror') assert.match(url, /^https:\/\/www\.apkmirror\.com\/apk\/.+-android-apk-download\/$/, pin.what);
	}
	const files = pins.flatMap((p): ReadonlyArray<{ file: string; sha256: string }> => p.files ?? [p]);
	assert.equal(new Set(files.map((p) => p.file)).size, files.length, 'file names collide');
	assert.equal(new Set(files.map((p) => p.sha256)).size, files.length, 'two files share a hash');
	for (const g of Object.values(GECKODRIVER)) assert.match(g.sha256, /^[0-9a-f]{64}$/);
});

test('a Play release: its base APK first, then its splits, named after the app and version', () => {
	for (const release of PLAY_RELEASES) {
		const app = PLAY_APPS[release.app];
		const pin = playPin(release);
		assert.equal(release.files[0].name, 'base', pin.what);
		assert.equal(new Set(release.files.map((f) => f.name)).size, release.files.length, `${pin.what}: a split twice`);
		for (const file of release.files) {
			assert.equal(file.file, playFile(release.app, release.versionName, file.name), pin.what);
			assert.match(file.sha256, /^[0-9a-f]{64}$/, pin.what);
			assert.ok(Number.isInteger(file.size) && file.size > 0, pin.what);
		}
		assert.deepEqual(pin.source, {
			kind: 'play',
			package: app.package,
			profile: app.profile,
			versionCode: release.versionCode,
			versionName: release.versionName
		});
		assert.equal(pin.minApi, Math.max(app.minApi, release.minSdk));
	}
	for (const [name, app] of Object.entries(PLAY_APPS)) {
		const releases = playReleases(name as keyof typeof PLAY_APPS);
		const majors = releases.map((r) => majorOf(r.versionName));
		if ('byMajor' in app && app.byMajor) assert.equal(new Set(majors).size, majors.length, `${app.what}: a major twice`);
		else assert.ok(releases.length <= 1, `${app.what}: one release is kept`);
	}
	const shaped = playPin({
		app: 'edge',
		versionCode: 1,
		versionName: '1.2',
		minSdk: 31,
		files: [{ name: 'base', sha256: 'a'.repeat(64), size: 1, file: playFile('edge', '1.2', 'base') }]
	});
	assert.equal(shaped.file, 'edge-1.2-base.apk');
	assert.equal(shaped.minApi, 31);
	assert.equal(playFile('chrome', '1', 'config.en'), 'chrome-1-config.en.apk');
	assert.equal(playFile('chrome', '1', 'a/b'), 'chrome-1-a_b.apk');
	assert.throws(() => playPin({ app: 'edge', versionCode: 1, versionName: '1', minSdk: 1, files: [] }), /base APK/);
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

test('Samsung Internet by major, ARM-only like Edge', () => {
	for (const [major, pin] of Object.entries(SAMSUNG)) {
		assert.equal(samsungFor(major), pin);
		assert.ok(pin.version.startsWith(`${major}.`), pin.what);
		assert.equal(pin.abi, 'arm64-v8a');
	}
	assert.throws(() => samsungFor('20'), /No pinned Samsung Internet 20/);
	assert.equal(EDGE.abi, 'arm64-v8a');
});

test('Chrome: the stable one, and 138 on Android 9', () => {
	assert.equal(chromeFor(28), CHROME_LAST_ON_28);
	assert.equal(chromeFor(29), CHROME_STABLE);
	assert.equal(CHROME_LAST_ON_28.version.split('.')[0], '138');
	assert.equal(apiLevel('37.0'), 37);
});

test('chromedriver 136 for Chrome 138 on Android 9, where 137 to 139 find no installed browser', () => {
	assert.equal(chromedriverPinFor(target({ chrome: 'pinned', api: '28' })), CHROMEDRIVER_FOR_CHROME_138);
	assert.equal(chromedriverPinFor(target({ browser: 'customtabs', host: 'chrome', api: '28' })), CHROMEDRIVER_FOR_CHROME_138);
	assert.equal(chromedriverPinFor(target({ chrome: 'image', api: '28' })), undefined);
	assert.equal(chromedriverPinFor(target({ chrome: 'pinned', api: '29' })), undefined);
	assert.equal(CHROMEDRIVER_FOR_CHROME_138.version.split('.')[0], '136');
	assert.match(CHROMEDRIVER_FOR_CHROME_138.sha256, /^[0-9a-f]{64}$/);
	assert.ok(CHROMEDRIVER_FOR_CHROME_138.url.startsWith('https://storage.googleapis.com/chrome-for-testing-public/136.'));
	assert.equal(CHROMEDRIVER_FOR_CHROME_138.disableBuildCheck, true);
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
	assert.equal(webviewFor('158'), WEBVIEW['158']);
	assert.throws(() => webviewFor('1'), /No pinned WebView 1/);
});

test('a pin below its lowest API level is refused before anything downloads', () => {
	assert.throws(() => pinsFor(target({ browser: 'webview', api: '31', browserVersion: '158' })), /needs API 32/);
	assert.throws(() => pinsFor(target({ browser: 'samsung', api: '29', image: 'google_apis', browserVersion: '31' })), /needs API 30/);
});

for (const t of targets)
	if (t.kind === 'android')
		test(`the matrix's ${t.id} installs its pinned browser`, () => {
			const pins = pinsFor(t);
			if (t.browser !== 'chrome' || t.chrome === 'pinned') assert.ok(pins.length > 0);
			if (t.browserVersion) assert.equal(pins.at(-1)?.version.split('.')[0], t.browserVersion);
		});
