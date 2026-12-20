import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allPins, GECKODRIVER } from '../devices/android/pins.ts';
import { readLock, type Lock } from '../devices/desktop/releases.ts';
import { PACKAGES } from '../devices/ios/versions.ts';
import {
	apkMirrorApp,
	checkPins,
	chromedriverMilestones,
	CHROMEDRIVER_BEHIND,
	collectPins,
	desktopPins,
	durationsUpdate,
	edgeFirstSeen,
	evidenceFor,
	firefoxReleased,
	formatResults,
	gradlePin,
	hashInSums,
	latestOnApkMirror,
	latestReleasedBy,
	lockAdditions,
	monthEnd,
	packageEntry,
	parseStatcounterCsv,
	previousMonth,
	readSources,
	statcounterCsvUrl,
	type Net,
	type Pinned
} from './pins.ts';

const HASH = 'a'.repeat(64);
const OTHER = 'b'.repeat(64);

test('every pin from the four sources is collected, once, with an address to check', () => {
	const sources = readSources();
	const pins = collectPins(sources);
	const ids = pins.map((p) => p.id);
	assert.equal(new Set(ids).size, ids.length, 'pin ids are unique');

	// Desktop: an entry per browser, driver and image in the lockfile.
	let artifacts = 0;
	for (const browsers of Object.values(sources.lock))
		for (const releases of Object.values(browsers ?? {}))
			for (const release of Object.values(releases ?? {}))
				artifacts += Number(!!release.browser) + Number(!!release.driver) + Number(!!release.image);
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
		else assert.match(pin.digest, /^sha256:[0-9a-f]{64}$/, pin.id);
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
				'157': {
					version: '157.0.8103.78',
					browser: { source: 'chrome', buildId: '157.0.8103.78', sha256: HASH },
					driver: { source: 'chromedriver', buildId: '157.0.8103.78', sha256: HASH }
				}
			},
			firefox: { '115': { version: '115.47.0esr', browser: { source: 'firefox', buildId: 'esr_115.47.0esr', sha256: HASH } } },
			msedge: {
				'104': { version: '104.0.1293.70', image: `selenium/standalone-edge@sha256:${HASH}`, tag: '104.0-20220831' },
				'120': {
					version: '120.0.2210.144',
					browser: {
						url: 'https://packages.microsoft.com/repos/edge/pool/main/m/microsoft-edge-stable/microsoft-edge-stable_120.0.2210.144-1_amd64.deb',
						sha256: HASH.toUpperCase(),
						path: 'opt/microsoft/msedge/msedge'
					}
				}
			}
		}
	};
	const pins = Object.fromEntries(desktopPins(lock).map((p) => [p.id, p]));
	assert.deepEqual(Object.keys(pins), [
		'desktop linux chrome 91 browser',
		'desktop linux chrome 91 driver',
		'desktop linux chrome 157 browser',
		'desktop linux chrome 157 driver',
		'desktop linux firefox 115 browser',
		'desktop linux msedge 104 image',
		'desktop linux msedge 120 browser'
	]);
	const url = (id: string) => (pins[id] as Extract<Pinned, { kind: 'url' }>).url;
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
	assert.throws(() => desktopPins({ mac: { chrome: { '157': lock.linux!.chrome!['157']! } } }), /platform mac/);
});

test('every lockfile entry in the repository resolves', () => {
	assert.doesNotThrow(() => desktopPins(readLock()));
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

// ---------------------------------------------------------------------------------------------
// The check against a fake network.

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;

function fakeNet(routes: Record<string, Handler>, pages: Record<string, string> = {}) {
	const calls: { url: string; method: string; range?: string }[] = [];
	const net: Net = {
		fetch: async (input, init = {}) => {
			const url = String(input);
			const headers = new Headers(init.headers);
			calls.push({ url, method: init.method ?? 'GET', ...(headers.get('range') ? { range: headers.get('range')! } : {}) });
			const handler = routes[url];
			if (!handler) return new Response(null, { status: 404 });
			return handler(url, init);
		},
		page: async (url) => {
			const page = pages[url];
			if (page === undefined) throw Error(`curl ${url}: The requested URL returned error: 404`);
			return page;
		}
	};
	return { net, calls };
}

const fast = { attempts: 2, backoffMs: 0 };
const ok = (headers: Record<string, string> = {}) => () => new Response(null, { status: 200, headers });
const pin = (fields: Partial<Extract<Pinned, { kind: 'url' }>> & { url: string }): Pinned => ({
	kind: 'url',
	id: fields.url.split('/').at(-1)!,
	source: 'test',
	...fields
});

test('the check passes what resolves and lists every broken pin with its reason', async () => {
	const pins: Pinned[] = [
		pin({ url: 'https://h/fine.zip', sha256: HASH }),
		pin({ url: 'https://h/gone.zip', sha256: HASH }),
		pin({ url: 'https://h/big.dmg', size: 5_000_000_000 }),
		pin({ url: 'https://h/resized.dmg', size: 5_000_000_000 }),
		pin({ url: 'https://h/signed.apk', sha256: HASH }),
		pin({ url: 'https://h/opera.apk', sha256: HASH, evidence: { kind: 'listed-hash', url: 'https://h/opera.apk.sha256sum' } }),
		pin({ url: 'https://h/changed.apk', sha256: HASH, evidence: { kind: 'listed-hash', url: 'https://h/changed.apk.sha256sum' } }),
		pin({ url: 'https://h/ff/a.tar.xz', sha256: HASH, evidence: { kind: 'sums', url: 'https://h/ff/SHA256SUMS', name: 'a.tar.xz' } }),
		pin({ url: 'https://h/ff/b.tar.xz', sha256: HASH, evidence: { kind: 'sums', url: 'https://h/ff/SHA256SUMS', name: 'b.tar.xz' } }),
		pin({
			url: 'https://h/pool/edge.deb',
			sha256: HASH,
			evidence: { kind: 'package-index', url: 'https://h/Packages', filename: 'pool/edge.deb' }
		}),
		{ kind: 'apkmirror', id: 'samsung', source: 'test', page: 'https://apk/samsung/', sha256: HASH },
		{ kind: 'apkmirror', id: 'edge', source: 'test', page: 'https://apk/edge/', sha256: HASH },
		{ kind: 'image', id: 'edge 104', source: 'test', repository: 'selenium/standalone-edge', digest: `sha256:${HASH}` },
		{ kind: 'image', id: 'edge 109', source: 'test', repository: 'selenium/standalone-edge', digest: `sha256:${OTHER}` }
	];
	let cancelled = 0;
	const body = () =>
		new ReadableStream({
			pull(controller) {
				controller.enqueue(new Uint8Array(1024));
			},
			cancel() {
				cancelled++;
			}
		});
	const { net, calls } = fakeNet(
		{
			'https://h/fine.zip': ok({ 'content-length': '10' }),
			'https://h/big.dmg': ok({ 'content-length': '5000000000' }),
			'https://h/resized.dmg': ok({ 'content-length': '4000000000' }),
			// A signed link that refuses HEAD and answers a range, without being read to its end.
			'https://h/signed.apk': (_, init) =>
				init.method === 'HEAD'
					? new Response(null, { status: 403 })
					: new Response(body(), { status: 206, headers: { 'content-range': 'bytes 0-0/12345' } }),
			'https://h/opera.apk': ok({ 'content-length': '10' }),
			'https://h/opera.apk.sha256sum': () => new Response(`${HASH.toUpperCase()}  opera.apk\n`),
			'https://h/changed.apk': ok({ 'content-length': '10' }),
			'https://h/changed.apk.sha256sum': () => new Response(OTHER),
			'https://h/ff/a.tar.xz': ok({ 'content-length': '10' }),
			'https://h/ff/b.tar.xz': ok({ 'content-length': '10' }),
			'https://h/ff/SHA256SUMS': () => new Response(`${HASH}  a.tar.xz\n${OTHER}  other.tar.xz\n`),
			'https://h/pool/edge.deb': ok({ 'content-length': '99' }),
			'https://h/Packages': () =>
				new Response(`Package: microsoft-edge-stable\nFilename: pool/edge.deb\nSize: 100\nSHA256: ${HASH}\n\nPackage: x\n`),
			'https://auth.docker.io/token?service=registry.docker.io&scope=repository:selenium/standalone-edge:pull': () =>
				Response.json({ token: 't' }),
			[`https://registry-1.docker.io/v2/selenium/standalone-edge/manifests/sha256:${HASH}`]: (_, init) => {
				assert.equal(new Headers(init.headers).get('authorization'), 'Bearer t');
				return new Response(null, { status: 200, headers: { 'docker-content-digest': `sha256:${HASH}` } });
			}
		},
		{
			'https://apk/samsung/': `<span>SHA-256: ${HASH}</span><a href="download/?key=0123abcd">Download</a>`,
			'https://apk/edge/': `<span>SHA-256: ${OTHER}</span><a href="download/?key=0123abcd">Download</a>`
		}
	);
	const results = await checkPins(pins, net, fast);
	const byId = Object.fromEntries(results.map((r) => [r.pin.id, r]));
	assert.deepEqual(
		results.map((r) => r.pin.id),
		pins.map((p) => p.id),
		'results keep the pins’ order'
	);
	const verdict = (id: string) => [byId[id]!.ok, byId[id]!.detail];
	assert.deepEqual(verdict('fine.zip'), [true, 'HTTP 200']);
	assert.deepEqual(verdict('gone.zip'), [false, 'HTTP 404']);
	assert.deepEqual(verdict('big.dmg'), [true, 'HTTP 200, 5000000000 bytes']);
	assert.deepEqual(verdict('resized.dmg'), [false, 'serves 4000000000 bytes, 5000000000 expected']);
	assert.deepEqual(verdict('signed.apk'), [true, 'HTTP 206']);
	assert.deepEqual(verdict('opera.apk'), [true, 'HTTP 200, SHA-256 as published']);
	assert.deepEqual(verdict('changed.apk'), [false, `https://h/changed.apk.sha256sum lists SHA-256 ${OTHER}, pinned ${HASH}`]);
	assert.deepEqual(verdict('a.tar.xz'), [true, 'HTTP 200, SHA-256 as published']);
	assert.deepEqual(verdict('b.tar.xz'), [false, 'https://h/ff/SHA256SUMS lists no b.tar.xz']);
	assert.deepEqual(verdict('edge.deb'), [false, 'serves 99 bytes, 100 expected'], 'the index’s size is compared too');
	assert.deepEqual(verdict('samsung'), [true, 'page shows the pinned SHA-256 and a download link']);
	assert.deepEqual(verdict('edge'), [false, `the page no longer shows SHA-256 ${HASH}`]);
	assert.deepEqual(verdict('edge 104'), [true, 'digest served by the registry']);
	assert.deepEqual(verdict('edge 109'), [false, 'registry answers HTTP 404']);

	assert.equal(cancelled, 1, 'the ranged download is cut off, never read');
	assert.ok(calls.every((c) => c.method === 'HEAD' || c.range === 'bytes=0-0' || !/\.(zip|dmg|apk|xz|deb)$/.test(c.url)), 'no pinned file is fetched whole');
	assert.equal(calls.filter((c) => c.url === 'https://h/ff/SHA256SUMS').length, 1, 'a published list is fetched once');
	assert.equal(calls.filter((c) => c.url.startsWith('https://auth.docker.io/')).length, 1, 'one token per repository');

	const report = formatResults(results);
	assert.match(report, /^Checked 14 pinned downloads: 7 fine, 7 broken\./);
	const broken = report.slice(report.indexOf('Broken:'), report.indexOf('Fine:'));
	for (const r of results.filter((r) => !r.ok)) assert.ok(broken.includes(`- ${r.pin.id} (test): `), `${r.pin.id} is listed as broken`);
	assert.ok(broken.includes('https://h/gone.zip: HTTP 404'));
	assert.ok(broken.includes(`selenium/standalone-edge@sha256:${OTHER}: registry answers HTTP 404`));
});

test('transient failures are tried again; a server that never answers is reported, not thrown', async () => {
	let tries = 0;
	const { net } = fakeNet({
		'https://h/flaky.zip': () => (++tries === 1 ? new Response(null, { status: 503 }) : new Response(null, { status: 200, headers: { 'content-length': '1' } })),
		'https://h/down.zip': () => {
			throw new TypeError('fetch failed');
		}
	});
	const [flaky, down] = await checkPins([pin({ url: 'https://h/flaky.zip', sha256: HASH }), pin({ url: 'https://h/down.zip', sha256: HASH })], net, fast);
	assert.deepEqual([flaky!.ok, tries], [true, 2]);
	assert.deepEqual([down!.ok, down!.detail], [false, 'fetch failed']);
});

test('a size that cannot be read fails the pin that pins one', async () => {
	const { net } = fakeNet({ 'https://h/quiet.dmg': ok() });
	const [result] = await checkPins([pin({ url: 'https://h/quiet.dmg', size: 10 })], net, fast);
	assert.deepEqual([result!.ok, result!.detail], [false, 'declares no size; 10 bytes expected']);
});

test('published lists are read as their formats are', () => {
	assert.equal(hashInSums(`${HASH}  linux/a.tar.bz2\n${OTHER} *linux/b.tar.bz2\n`, 'linux/b.tar.bz2'), OTHER);
	assert.equal(hashInSums(`${HASH}  linux/a.tar.bz2\n`, 'linux/a.tar'), undefined);
	assert.deepEqual(packageEntry(`Filename: a.deb\nSize: 5\nSHA256: ${HASH.toUpperCase()}\n\nFilename: b.deb\n`, 'a.deb'), { sha256: HASH, size: 5 });
	assert.equal(packageEntry('Filename: a.deb\n', 'c.deb'), undefined);
});

// ---------------------------------------------------------------------------------------------
// refresh's pure parts.

test('the snapshot is of the newest complete month', () => {
	assert.equal(previousMonth(new Date('2026-12-20T10:00:00Z')), '2026-11');
	assert.equal(previousMonth(new Date('2027-01-01T00:00:00Z')), '2026-12');
	assert.equal(monthEnd('2026-11'), Date.UTC(2026, 11, 1));
	assert.equal(monthEnd('2026-12'), Date.UTC(2027, 0, 1));
	const url = new URL(statcounterCsvUrl('2026-11'));
	assert.equal(url.origin + url.pathname, 'https://gs.statcounter.com/chart.php');
	assert.equal(url.searchParams.get('region_hidden'), 'IT');
	assert.equal(url.searchParams.get('device_hidden'), 'desktop');
	assert.equal(url.searchParams.get('statType_hidden'), 'browser_version');
	assert.equal(url.searchParams.get('fromInt'), '202611');
	assert.equal(url.searchParams.get('toMonthYear'), '2026-11');
	assert.equal(url.searchParams.get('csv'), '1');
});

test("StatCounter's CSV is taken only when it is the month asked for and adds up", () => {
	const csv = [
		'"Browser Version","Market Share Perc. (Nov 2026)"',
		'"Chrome 157.0",60',
		'"Edge 157",20',
		'"Firefox 160.0",19.5',
		'"Other",0.5'
	].join('\n');
	assert.deepEqual(parseStatcounterCsv(csv + '\n', '2026-11'), {
		'Chrome 157.0': 60,
		'Edge 157': 20,
		'Firefox 160.0': 19.5,
		Other: 0.5
	});
	assert.throws(() => parseStatcounterCsv(csv, '2026-10'), /not "Browser Version","Market Share Perc\. \(Oct 2026\)"/);
	assert.throws(() => parseStatcounterCsv(csv.replace('60', '40'), '2026-11'), /add up to 80\.00%/);
	assert.throws(() => parseStatcounterCsv(csv.replace('"Edge 157",20', '"Safari 27.2",20'), '2026-11'), /no Edge release/);
	assert.throws(() => parseStatcounterCsv('<html>blocked</html>', '2026-11'), /starts/);
	assert.throws(() => parseStatcounterCsv(csv + '\n"Opera",n/a', '2026-11'), /not "label",share/);
});

test("each browser's stable major at a month's end comes from its first release before it", () => {
	const end = monthEnd('2026-11');
	const firefox = firefoxReleased({ '160.0': '2026-11-10', '161.0': '2026-11-24', '162.0': '2026-12-08', '161.0.1': '2026-11-30' });
	assert.equal(latestReleasedBy(firefox, end), 161);
	const listing = [
		'<a href="./microsoft-edge-stable_157.0.4341.60-1_amd64.deb">microsoft-edge-stable_157.0.4341.60-1_amd64.deb</a>   13-Nov-2026 21:58  206.3 MB',
		'<a href="./microsoft-edge-stable_158.0.4370.61-1_amd64.deb">microsoft-edge-stable_158.0.4370.61-1_amd64.deb</a>   03-Dec-2026 21:07  206.5 MB',
		'<a href="./microsoft-edge-stable_158.0.4370.33-1_amd64.deb">microsoft-edge-stable_158.0.4370.33-1_amd64.deb</a>   30-Nov-2026 23:59  206.3 MB',
		'<a href="./microsoft-edge-stable_159.0.4402.55-1_amd64.deb">microsoft-edge-stable_159.0.4402.55-1_amd64.deb</a>   01-Dec-2026 00:00  206.9 MB'
	].join('\n');
	const edge = edgeFirstSeen(listing);
	assert.equal(edge.get(158), Date.UTC(2026, 10, 30, 23, 59), 'the first package of a major counts');
	assert.equal(latestReleasedBy(edge, end), 158, 'a package on the 1st belongs to the next month');
	assert.equal(latestReleasedBy(new Map(), end), undefined);
});

test('the chromedriver window covers the milestones Brave, Vivaldi and Opera may be on', () => {
	const published = new Set([150, 151, 152, 153, 154, 155, 156, 157, 158, 159, 161]);
	assert.deepEqual(chromedriverMilestones({ stable: 159, beta: 161 }, published), [153, 154, 155, 156, 157, 158, 159, 161]);
	assert.equal(159 - CHROMEDRIVER_BEHIND, 153);
	assert.deepEqual(chromedriverMilestones({ stable: 159, beta: 159 }, published, [151, 170]), [151, 153, 154, 155, 156, 157, 158, 159]);
});

test('what lock.ts added is reported per release', () => {
	const release = (version: string) => ({ version, driver: { source: 'chromedriver' as const, buildId: version, sha256: HASH } });
	const before: Lock = { linux: { chromedriver: { '159': release('159.0.1') } } };
	const after: Lock = {
		linux: { chromedriver: { '159': release('159.0.1'), '161': release('161.0.2') }, chrome: { '133': release('133.0.3') } }
	};
	assert.deepEqual(lockAdditions(before, after), ['chromedriver 161: 161.0.2', 'chrome 133: 133.0.3']);
	assert.deepEqual(lockAdditions(after, after), []);
	assert.deepEqual(lockAdditions(before, { linux: { chromedriver: { '159': release('159.0.9') } } }), ['chromedriver 159: re-pinned as 159.0.9']);
});

test("APKMirror's newest stable release is read from its app page", () => {
	const app = apkMirrorApp(
		'https://www.apkmirror.com/apk/microsoft-corporation/microsoft-edge/microsoft-edge-159-0-4402-56-release/microsoft-edge-159-0-4402-56-android-apk-download/'
	);
	assert.equal(app, 'microsoft-corporation/microsoft-edge');
	const listing = [
		`<a href="/apk/${app}/microsoft-edge-158-0-4370-61-release/">`,
		`<a href="/apk/${app}/microsoft-edge-159-0-4402-56-release/">`,
		`<a href="/apk/${app}/microsoft-edge-160-0-4420-1-beta-release/">`,
		`<a href="/apk/${app}/microsoft-edge-1000-0-0-1-release/x">`,
		'<a href="/apk/other/app/app-999-0-release/">'
	].join('\n');
	assert.equal(latestOnApkMirror(listing, app), '159.0.4402.56');
	assert.equal(latestOnApkMirror('', app), undefined);
	assert.throws(() => apkMirrorApp('https://example.com/x'), /Not an APKMirror page/);
});

test("main's measured durations replace older ones, checked by the schema", () => {
	const measured = (at: string, minutes: Record<string, number>) =>
		JSON.stringify({ measured: at, run: 'https://github.com/o/r/actions/runs/1', minutes });
	const next = measured('2026-12-19T10:00:00Z', { 'desktop-chrome': 42.5, 'ios-safari-27-2': 180 });
	const first = durationsUpdate(next, undefined);
	assert.equal(first.line, 'durations.json: 2 targets measured 2026-12-19T10:00:00Z (https://github.com/o/r/actions/runs/1)');
	assert.deepEqual(JSON.parse(first.content!), JSON.parse(next));
	assert.ok(first.content!.endsWith('}\n') && first.content!.includes('\n\t"measured"'), 'written as publish writes it');
	assert.ok(durationsUpdate(next, measured('2026-12-12T10:00:00Z', { 'desktop-chrome': 40 })).content, 'a newer measurement is taken');
	const same = durationsUpdate(next, next);
	assert.equal(same.content, undefined, 'the same run is not written again');
	assert.match(same.line, /nothing newer on main/);
	assert.equal(durationsUpdate(measured('2026-12-01T10:00:00Z', {}), next).content, undefined, 'an older run never replaces a newer one');
	assert.throws(() => durationsUpdate(measured('2026-12-19T10:00:00Z', { 'desktop-chrome': -1 }), undefined), /Durations schema/);
	assert.throws(() => durationsUpdate('{"minutes":{}}', undefined), /Durations schema/);
	assert.throws(() => durationsUpdate('not json', undefined), SyntaxError);
});
