// Pinned downloads without the network: APKMirror's three pages served from here (refusing first, as
// its bot protection does), the waits a refusal asks for, and the cache entries each target's files
// are kept under.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { CheckedTarget } from '../../config/schema.ts';
import { HttpError, backoffMs, isBusy, retryAfterMs } from '../../download.ts';
import type { AndroidTarget } from './browsers.ts';
import type { Play } from '../../pins/play/release.ts';
import { CACHE_SLOTS, apkMirror, cachePath, cachePlan, fetchPin, fetchPinned, lastResponse, pinKey, pinPath, titleOf } from './download.ts';
import { CHROME_LAST_ON_28, CHROME_STABLE, WEBVIEW, playFile, playPin } from './pins.ts';

test('Retry-After in seconds or as a date; nothing when absent or unreadable', () => {
	const now = Date.parse('2026-12-20T10:00:00Z');
	assert.equal(retryAfterMs('120', now), 120_000);
	assert.equal(retryAfterMs(' 0 ', now), 0);
	assert.equal(retryAfterMs('Sun, 20 Dec 2026 10:01:30 GMT', now), 90_000);
	assert.equal(retryAfterMs('Sun, 20 Dec 2026 09:00:00 GMT', now), 0);
	assert.equal(retryAfterMs(undefined, now), undefined);
	assert.equal(retryAfterMs('soon', now), undefined);
});

test('a refusal waits as long as it asks, else doubles with jitter; other failures as before', () => {
	const refused = (status: number, retryAfter?: number) => new HttpError('https://x/', status, retryAfter);
	assert.equal(backoffMs(refused(429, 42_000), 1), 42_000);
	assert.equal(backoffMs(refused(503, 0), 1), 1000);
	assert.equal(backoffMs(refused(403, 3_600_000), 1), 5 * 60_000);
	// 15 s doubled per attempt, ±50 %.
	assert.equal(backoffMs(refused(403), 1, () => 0), 7500);
	assert.equal(backoffMs(refused(403), 1, () => 0.5), 15_000);
	assert.equal(backoffMs(refused(403), 3, () => 0.5), 60_000);
	assert.equal(backoffMs(refused(403), 9, () => 0.99), 5 * 60_000);
	assert.equal(backoffMs(refused(404), 2), 10_000);
	assert.equal(backoffMs(Error('curl: (6) Could not resolve host'), 2), 10_000);
	assert.ok(isBusy(refused(403)) && isBusy(refused(503)) && !isBusy(refused(404)) && !isBusy(Error('x')));
});

test("a header dump's last response, after redirects; a refused page's title", () => {
	const dump =
		'HTTP/1.1 301 Moved Permanently\r\nLocation: /a/\r\n\r\n' +
		'HTTP/2 403 \r\nserver: cloudflare\r\ncf-mitigated: challenge\r\nRetry-After: 30\r\n\r\n';
	const answer = lastResponse(dump);
	assert.equal(answer.status, 403);
	assert.equal(answer.get('cf-mitigated'), 'challenge');
	assert.equal(answer.get('retry-after'), '30');
	assert.equal(answer.get('location'), undefined);
	assert.equal(titleOf('<html><head><title>Just a\n moment...</title></head>'), 'Just a moment...');
	assert.equal(titleOf('<html></html>'), undefined);
});

/** APKMirror's variant page, key page and file, refusing the variant page `refusals` times first. */
async function fakeApkMirror(file: Buffer, refusals: number) {
	const seen: Array<{ path: string; referer?: string; cookie?: string; agent?: string }> = [];
	let refused = 0;
	const server = createServer((req: IncomingMessage, res: ServerResponse): void => {
		const path = req.url ?? '';
		seen.push({ path, referer: req.headers.referer, cookie: req.headers.cookie, agent: req.headers['user-agent'] });
		if (path === '/apk/vendor/app/app-1-0-android-apk-download/') {
			if (refused < refusals) {
				refused++;
				res.writeHead(403, { 'retry-after': '1', 'cf-mitigated': 'challenge', 'content-type': 'text/html' });
				res.end('<html><head><title>Just a moment...</title></head></html>');
				return;
			}
			res.writeHead(200, { 'set-cookie': 'session=abc; Path=/', 'content-type': 'text/html' });
			res.end('<a href="/apk/vendor/app/app-1-0-android-apk-download/download/?key=0a1b2c&amp;forcebaseapk=true">Download</a>');
			return;
		}
		if (path === '/apk/vendor/app/app-1-0-android-apk-download/download/?key=0a1b2c&forcebaseapk=true') {
			res.writeHead(200, { 'content-type': 'text/html' });
			res.end('<a href="/wp-content/themes/APKMirror/download.php?id=7&amp;key=3d4e5f&amp;forcebaseapk=true">here</a>');
			return;
		}
		if (path === '/wp-content/themes/APKMirror/download.php?id=7&key=3d4e5f&forcebaseapk=true') {
			res.writeHead(200, { 'content-type': 'application/vnd.android.package-archive' });
			res.end(file);
			return;
		}
		res.writeHead(404);
		res.end();
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	return { origin, seen, page: `${origin}/apk/vendor/app/app-1-0-android-apk-download/`, close: () => server.close() };
}

test('APKMirror: asked again after the wait a refusal names, then the same three pages as android.sh', async () => {
	const apk = Buffer.from('PK pretend apk');
	const site = await fakeApkMirror(apk, 1);
	const cache = await mkdtemp(join(tmpdir(), 'apkmirror-test-'));
	const lines: string[] = [];
	try {
		const pin = { sha256: createHash('sha256').update(apk).digest('hex'), source: { kind: 'apkmirror' as const, page: site.page }, file: 'app-1.0.apk' };
		const path = await fetchPinned(pin, cache, (line) => lines.push(line));
		assert.equal(path, pinPath(pin, cache));
		assert.deepEqual(await readFile(path), apk);
		assert.ok(lines.some((l) => /HTTP 403 \(cf-mitigated challenge, page "Just a moment\.\.\."\), Retry-After 1 s; asking again in 1 s/.test(l)), lines.join('\n'));
		const [refusal, variant, key, file] = site.seen;
		assert.equal(refusal.referer, `${site.origin}/`);
		assert.equal(variant.referer, `${site.origin}/`);
		assert.equal(key.referer, site.page);
		assert.equal(key.cookie, 'session=abc');
		assert.equal(file.referer, `${site.page}download/?key=0a1b2c&forcebaseapk=true`);
		assert.match(file.agent ?? '', /Chrome\//);
		assert.equal(site.seen.length, 4);
	} finally {
		site.close();
		await rm(cache, { recursive: true, force: true });
	}
});

test('APKMirror: a refusal that lasts fails with its status, Retry-After and the page it showed', async () => {
	const site = await fakeApkMirror(Buffer.from('x'), 99);
	const dir = await mkdtemp(join(tmpdir(), 'apkmirror-test-'));
	try {
		await assert.rejects(
			apkMirror(site.page, join(dir, 'out.apk'), () => {}, 2),
			(error: unknown) =>
				error instanceof HttpError &&
				error.status === 403 &&
				error.retryAfter === 1000 &&
				/cf-mitigated challenge, page "Just a moment\.\.\."/.test(error.message)
		);
		assert.equal(site.seen.length, 2);
	} finally {
		site.close();
		await rm(dir, { recursive: true, force: true });
	}
});

/** A target as the matrix would write it (as pins.test.ts makes them). */
const target = (fields: Partial<AndroidTarget>): AndroidTarget =>
	CheckedTarget.parse({
		runner: 'ubuntu-24.04',
		id: 'android-test',
		device: 'pixel_5',
		screens: [{ text: 1, dark: false, turned: false }],
		...fields
	}) as AndroidTarget;

test('each pinned file is cached under its own SHA-256, shared by every target that installs it', () => {
	const cache = '/home/runner/work/MyBicocca/MyBicocca/.cache/mybicocca';
	const chrome = (api: string, family: AndroidTarget['family']) =>
		cachePlan(target({ kind: 'android', browser: 'chrome', api, family, image: 'playstore', chrome: 'pinned' }), cache);
	assert.deepEqual(chrome('28', 'phone').map((p) => p.key), [`android-pin-${CHROME_LAST_ON_28.sha256}`]);
	assert.deepEqual(chrome('33', 'phone').map((p) => p.key), chrome('35', 'tablet').map((p) => p.key));
	assert.equal(chrome('33', 'phone')[0].key, `android-pin-${pinKey(CHROME_STABLE)}`);
	assert.equal(chrome('33', 'phone')[0].path, resolve(cachePath(CHROME_STABLE, cache)));
	// The WebView's other signature too: which one installs is only found on the device.
	const webview = cachePlan(target({ kind: 'android', browser: 'webview', api: '32', family: 'phone', image: 'google_apis', browserVersion: '158' }), cache);
	assert.deepEqual(webview.map((p) => p.pin.sha256), [WEBVIEW['158'].sha256, WEBVIEW['158'].alternative!.sha256]);
	assert.ok(webview.length <= CACHE_SLOTS);
	// The image's own Chrome downloads nothing.
	assert.deepEqual(cachePlan(target({ kind: 'android', browser: 'chrome', api: '28', family: 'phone', image: 'playstore', chrome: 'image' }), cache), []);
});

test("a Play pin's files share one cache entry: a folder named by a hash over theirs", () => {
	const cache = '/cache';
	const files = (second: string) => [
		{ name: 'base', sha256: 'a'.repeat(64), size: 1, file: playFile('chrome', '1.0', 'base') },
		{ name: 'config.en', sha256: second, size: 1, file: playFile('chrome', '1.0', 'config.en') }
	];
	const pin = playPin({ app: 'chrome', versionCode: 1, versionName: '1.0', minSdk: 29, files: files('b'.repeat(64)) });
	const other = playPin({ app: 'chrome', versionCode: 1, versionName: '1.0', minSdk: 29, files: files('c'.repeat(64)) });
	assert.match(pinKey(pin), /^[0-9a-f]{64}$/);
	assert.notEqual(pinKey(pin), pinKey(other), 'a split that changes changes the key');
	assert.notEqual(pinKey(pin), pin.sha256);
	assert.equal(cachePath(pin, cache), join(cache, 'pins', `${pinKey(pin).slice(0, 16)}-chrome-1.0`));
	assert.equal(cachePath(CHROME_LAST_ON_28, cache), pinPath(CHROME_LAST_ON_28, cache));
	assert.equal(pinKey(CHROME_LAST_ON_28), CHROME_LAST_ON_28.sha256);
});

test("a Play pin's files are asked of the mirror; a file it lacks, of Google Play by the pinned versionCode; the pins decide", async () => {
	const base = Buffer.from('the base apk');
	const split = Buffer.from('the split');
	const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
	const served = new Map<string, Buffer>();
	const asked: string[] = [];
	const server = createServer((req, res) => {
		asked.push(req.url ?? '');
		const body = served.get(req.url ?? '');
		if (!body) return void res.writeHead(404).end();
		res.writeHead(200).end(body);
	});
	server.listen(0);
	await new Promise((ready) => server.once('listening', ready));
	const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	const release = {
		app: 'chrome' as const,
		versionCode: 815410708,
		versionName: '159.0.8154.107',
		minSdk: 29,
		files: [
			{ name: 'base', sha256: sha(base), size: base.length, file: playFile('chrome', '159.0.8154.107', 'base') },
			{ name: 'config.en', sha256: sha(split), size: split.length, file: playFile('chrome', '159.0.8154.107', 'config.en') }
		]
	};
	const pin = playPin(release);
	const cache = await mkdtemp(join(tmpdir(), 'play-pin-'));
	// Google Play, as a fake: the delivery of the pinned versionCode, its files on a CDN of the same server.
	let deliveries = 0;
	const play = () =>
		({
			delivery: async (pkg: string, profile: string, versionCode: number) => {
				deliveries++;
				assert.deepEqual([pkg, profile, versionCode], ['com.android.chrome', 'x86_64', 815410708]);
				return {
					delivery: {
						base: { url: `${origin}/cdn/base`, size: null, sha256: null },
						splits: [{ name: 'config.en', url: `${origin}/cdn/split`, size: null, sha256: null }],
						cookies: new Map()
					},
					headers: {}
				};
			}
		}) as unknown as Play;
	try {
		served.set(`/android-apks/${sha(base)}.apk`, base);
		served.set(`/android-apks/${sha(split)}.apk`, split);
		const paths = await fetchPin(pin, cache, () => {}, `${origin}/`, play);
		assert.deepEqual(paths, release.files.map((f) => join(cachePath(pin, cache), f.file)));
		assert.deepEqual(await readFile(paths[1]), split);
		assert.equal(deliveries, 0, 'the mirror had both: Google Play is not asked');

		// The split is not on the mirror: Google Play delivers it, once.
		await rm(cache, { recursive: true, force: true });
		served.delete(`/android-apks/${sha(split)}.apk`);
		served.set('/cdn/split', split);
		const lines: string[] = [];
		assert.deepEqual(await readFile((await fetchPin(pin, cache, (l) => lines.push(l), `${origin}/`, play))[1]), split);
		assert.equal(deliveries, 1);
		assert.ok(lines.some((l) => /config\.en\.apk is not on the mirror .*: asking Google Play/.test(l)), lines.join('\n'));

		// No mirror (a person's machine): every file from Google Play; other bytes are refused by the pin.
		await rm(cache, { recursive: true, force: true });
		served.set('/cdn/base', Buffer.from('tampered'));
		await assert.rejects(fetchPin(pin, cache, () => {}, undefined, play), /SHA-256/);
	} finally {
		server.close();
		await rm(cache, { recursive: true, force: true });
	}
});

test('an APKMirror pin is asked of the mirror first; a file it lacks, of APKMirror; its hash decides either way', async () => {
	const apk = Buffer.from('the pinned apk');
	const sha256 = createHash('sha256').update(apk).digest('hex');
	const served = new Map<string, Buffer>();
	const asked: string[] = [];
	const server = createServer((req, res) => {
		asked.push(req.url ?? '');
		const body = served.get(req.url ?? '');
		if (!body) return void res.writeHead(404).end();
		res.writeHead(200).end(body);
	});
	server.listen(0);
	await new Promise((ready) => server.once('listening', ready));
	const mirror = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
	const cache = await mkdtemp(join(tmpdir(), 'mirror-'));
	// APKMirror stands in as a page that is never there: reaching it shows the mirror was passed by.
	const pin = { sha256, file: 'app.apk', source: { kind: 'apkmirror' as const, page: `${mirror}apkmirror/page/` } };
	try {
		served.set(`/android-apks/${sha256}.apk`, apk);
		assert.deepEqual(await readFile(await fetchPinned(pin, cache, () => {}, mirror)), apk);
		assert.deepEqual(asked, [`/android-apks/${sha256}.apk`]);

		// Not on the mirror: APKMirror is asked (here it fails, after the mirror's 404).
		served.clear();
		asked.length = 0;
		const missing = { ...pin, sha256: createHash('sha256').update('another').digest('hex') };
		await assert.rejects(fetchPinned(missing, cache, () => {}, mirror));
		assert.ok(asked.some((url) => url.startsWith('/apkmirror/')), asked.join(' '));

		// A mirror serving other bytes is refused by the hash, never trusted.
		served.set(`/android-apks/${missing.sha256}.apk`, Buffer.from('tampered'));
		await assert.rejects(fetchPinned(missing, cache, () => {}, mirror), /SHA-256/);
	} finally {
		server.close();
		await rm(cache, { recursive: true, force: true });
	}
});
