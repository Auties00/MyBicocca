import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allPins, GECKODRIVER } from '../devices/android/pins.ts';
import type { Lock } from '../devices/desktop/releases.ts';
import { PACKAGES } from '../devices/ios/versions.ts';
import { collectPins, desktopPins, evidenceFor, gradlePin, readSources, type Pinned } from './collect.ts';

const HASH = 'a'.repeat(64);

test('every pin from the four sources is collected, once, with an address to check', () => {
	const sources = readSources();
	const pins = collectPins(sources);
	const ids = pins.map((p) => p.id);
	assert.equal(new Set(ids).size, ids.length, 'pin ids are unique');

	// Desktop: an entry per browser, driver and image in the lockfile, and per package beside one.
	let artifacts = 0;
	for (const browsers of Object.values(sources.lock))
		for (const releases of Object.values(browsers ?? {}))
			for (const release of Object.values(releases ?? {})) {
				artifacts += Number(!!release.browser) + Number(!!release.driver) + Number(!!release.image);
				for (const artifact of [release.browser, release.driver])
					if (artifact && 'with' in artifact) artifacts += artifact.with?.length ?? 0;
			}
	assert.equal(pins.filter((p) => p.source.endsWith('releases.lock.json')).length, artifacts);
	// Android: every APK (TestDPC among them) and every geckodriver.
	assert.equal(
		pins.filter((p) => p.source.endsWith('android/pins.ts')).length,
		allPins().length + Object.keys(GECKODRIVER).length
	);
	assert.ok(ids.includes('android TestDPC 9.0.12'));
	// iOS: each runtime's disk image, by size.
	for (const [version, pkg] of Object.entries(PACKAGES))
		assert.deepEqual(
			pins.find((p) => p.id === `ios runtime ${version}`),
			{ kind: 'url', id: `ios runtime ${version}`, source: 'devices/ios/versions.ts', url: pkg.url, size: pkg.size }
		);
	// Gradle: the wrapper's distribution, confirmed by Gradle's .sha256.
	const gradle = pins.find((p) => p.id === 'gradle wrapper distribution');
	assert.ok(gradle?.kind === 'url' && gradle.url.startsWith('https://services.gradle.org/distributions/'));
	assert.equal(gradle.evidence?.kind, 'listed-hash');

	for (const pin of pins) {
		if (pin.kind === 'url') {
			assert.match(pin.url, /^https:\/\//, pin.id);
			assert.ok(pin.sha256 || pin.size, `${pin.id} pins a hash or a size`);
			if (pin.sha256) assert.match(pin.sha256, /^[0-9a-f]{64}$/, pin.id);
		} else if (pin.kind === 'apkmirror') assert.match(pin.page, /^https:\/\/www\.apkmirror\.com\/apk\//, pin.id);
		else if (pin.kind === 'play') {
			assert.ok(pin.files.length > 0 && pin.files[0].name === 'base', `${pin.id} pins its base APK first`);
			for (const file of pin.files) {
				assert.match(file.sha256, /^[0-9a-f]{64}$/, pin.id);
				assert.ok(file.size > 0, pin.id);
			}
		} else assert.match(pin.digest, /^sha256:[0-9a-f]{64}$/, pin.id);
	}
});

test('desktop artifacts resolve to the addresses @puppeteer/browsers downloads, with the evidence published for them', () => {
	const lock: Lock = {
		linux: {
			chrome: {
				'91': {
					version: '91.0.4472.0',
					browser: { source: 'chromium', buildId: '870763', sha256: HASH },
					driver: { url: 'https://storage.googleapis.com/x/chromedriver_linux64.zip', sha256: HASH, path: 'c' }
				},
				'109': {
					version: '109.0.5414.119',
					browser: {
						url: 'https://snapshot.debian.org/archive/debian-security/20230126T183010Z/pool/updates/main/c/chromium/chromium_109.0.5414.119-1~deb11u1_amd64.deb',
						sha256: HASH,
						path: 'usr/lib/chromium/chromium',
						with: [{ url: 'https://snapshot.debian.org/archive/debian-security/20230918T213615Z/pool/updates/main/f/flac/libflac8_1.3.3-2%2Bdeb11u2_amd64.deb', sha256: HASH }],
						libraryPath: ['usr/lib/x86_64-linux-gnu']
					},
					driver: { url: 'https://snapshot.debian.org/d/chromium-driver.deb', sha256: HASH, path: 'usr/bin/chromedriver' }
				},
				'157': {
					version: '157.0.8103.78',
					browser: { source: 'chrome', buildId: '157.0.8103.78', sha256: HASH },
					driver: { source: 'chromedriver', buildId: '157.0.8103.78', sha256: HASH }
				}
			},
			firefox: {
				'115': {
					version: '115.47.0esr',
					browser: { source: 'firefox', buildId: 'esr_115.47.0esr', sha256: HASH },
					driver: { url: 'https://github.com/mozilla/geckodriver/releases/download/v0.35.0/geckodriver-v0.35.0-linux64.tar.gz', sha256: HASH, path: 'geckodriver' }
				}
			},
			msedge: {
				'104': { version: '104.0.1293.70', image: `selenium/standalone-edge@sha256:${HASH}`, tag: '104.0-20220831' },
				'120': {
					version: '120.0.2210.144',
					browser: {
						url: 'https://packages.microsoft.com/repos/edge/pool/main/m/microsoft-edge-stable/microsoft-edge-stable_120.0.2210.144-1_amd64.deb',
						sha256: HASH.toUpperCase(),
						path: 'opt/microsoft/msedge/msedge'
					},
					driver: { url: 'https://msedgedriver.microsoft.com/120.0.2210.144/edgedriver_linux64.zip', sha256: HASH, path: 'msedgedriver' }
				}
			}
		}
	};
	const pins = Object.fromEntries(desktopPins(lock).map((p) => [p.id, p]));
	assert.deepEqual(Object.keys(pins), [
		'desktop linux chrome 91 browser',
		'desktop linux chrome 91 driver',
		'desktop linux chrome 109 browser',
		'desktop linux chrome 109 browser libflac8_1.3.3-2+deb11u2_amd64.deb',
		'desktop linux chrome 109 driver',
		'desktop linux chrome 157 browser',
		'desktop linux chrome 157 driver',
		'desktop linux firefox 115 browser',
		'desktop linux firefox 115 driver',
		'desktop linux msedge 104 image',
		'desktop linux msedge 120 browser',
		'desktop linux msedge 120 driver'
	]);
	const url = (id: string) => (pins[id] as Extract<Pinned, { kind: 'url' }>).url;
	assert.equal(
		url('desktop linux chrome 109 browser libflac8_1.3.3-2+deb11u2_amd64.deb'),
		'https://snapshot.debian.org/archive/debian-security/20230918T213615Z/pool/updates/main/f/flac/libflac8_1.3.3-2%2Bdeb11u2_amd64.deb'
	);
	assert.equal(url('desktop linux chrome 91 browser'), 'https://storage.googleapis.com/chromium-browser-snapshots/Linux_x64/870763/chrome-linux.zip');
	assert.equal(
		url('desktop linux chrome 157 driver'),
		'https://storage.googleapis.com/chrome-for-testing-public/157.0.8103.78/linux64/chromedriver-linux64.zip'
	);
	assert.deepEqual((pins['desktop linux firefox 115 browser'] as Extract<Pinned, { kind: 'url' }>).evidence, {
		kind: 'sums',
		url: 'https://archive.mozilla.org/pub/firefox/releases/115.47.0esr/SHA256SUMS',
		name: 'linux-x86_64/en-US/firefox-115.47.0esr.tar.bz2'
	});
	assert.deepEqual(pins['desktop linux msedge 104 image'], {
		kind: 'image',
		id: 'desktop linux msedge 104 image',
		source: 'devices/desktop/releases.lock.json',
		repository: 'selenium/standalone-edge',
		digest: `sha256:${HASH}`
	});
	const edge = pins['desktop linux msedge 120 browser'] as Extract<Pinned, { kind: 'url' }>;
	assert.equal(edge.sha256, HASH, 'hashes are compared in lower case');
	assert.deepEqual(edge.evidence, {
		kind: 'package-index',
		url: 'https://packages.microsoft.com/repos/edge/dists/stable/main/binary-amd64/Packages',
		filename: 'pool/main/m/microsoft-edge-stable/microsoft-edge-stable_120.0.2210.144-1_amd64.deb'
	});
	assert.throws(() => desktopPins({ linux: { msedge: { '104': { version: '104', image: 'selenium/standalone-edge:104.0' } } } }), /name@sha256/);
	assert.throws(() => desktopPins({ mac: { chrome: { '157': lock.linux.chrome!['157'] } } }), /platform mac/);
});

test('the Gradle wrapper pin undoes the properties escapes', () => {
	const pin = gradlePin(
		'# comment\ndistributionUrl=https\\://services.gradle.org/distributions/gradle-9.3.1-bin.zip\ndistributionSha256Sum=' + HASH + '\n'
	);
	assert.deepEqual(pin, {
		kind: 'url',
		id: 'gradle wrapper distribution',
		source: 'devices/android/apps/gradle/wrapper/gradle-wrapper.properties',
		url: 'https://services.gradle.org/distributions/gradle-9.3.1-bin.zip',
		sha256: HASH,
		evidence: { kind: 'listed-hash', url: 'https://services.gradle.org/distributions/gradle-9.3.1-bin.zip.sha256' }
	});
	assert.throws(() => gradlePin('distributionUrl=https\\://x/gradle.zip\n'), /distributionSha256Sum/);
});

test('Opera APKs are confirmed by the .sha256sum beside them; other hosts publish nothing to compare', () => {
	assert.deepEqual(evidenceFor('https://get.geo.opera.com/pub/opera/android/10500/Opera.apk'), {
		kind: 'listed-hash',
		url: 'https://get.geo.opera.com/pub/opera/android/10500/Opera.apk.sha256sum'
	});
	assert.equal(evidenceFor('https://archive.mozilla.org/pub/fenix/releases/162.0.1/android/x.apk'), undefined);
	assert.equal(evidenceFor('https://github.com/googlesamples/android-testdpc/releases/download/v9.0.12/TestDPC_9.0.12.apk'), undefined);
});
