import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkPins, formatResults, hashInSums, packageEntry } from './check.ts';
import type { Pinned } from './collect.ts';
import type { Net } from './net.ts';

const HASH = 'a'.repeat(64);
const OTHER = 'b'.repeat(64);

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
		{ kind: 'apkmirror', id: 'chrome-138', source: 'test', page: 'https://apk/chrome-138/', sha256: HASH },
		{ kind: 'apkmirror', id: 'webview-158', source: 'test', page: 'https://apk/webview-158/', sha256: HASH },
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
			'https://apk/chrome-138/': `<span>SHA-256: ${HASH}</span><a href="download/?key=0123abcd">Download</a>`,
			'https://apk/webview-158/': `<span>SHA-256: ${OTHER}</span><a href="download/?key=0123abcd">Download</a>`
		}
	);
	const results = await checkPins(pins, net, fast, undefined);
	const byId = Object.fromEntries(results.map((r) => [r.pin.id, r]));
	assert.deepEqual(
		results.map((r) => r.pin.id),
		pins.map((p) => p.id),
		'results keep the pins’ order'
	);
	const verdict = (id: string) => [byId[id].ok, byId[id].detail];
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
	assert.deepEqual(verdict('chrome-138'), [true, 'page shows the pinned SHA-256 and a download link']);
	assert.deepEqual(verdict('webview-158'), [false, `the page no longer shows SHA-256 ${HASH}`]);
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

test('a Google Play pin is checked on the mirror, every file at its pinned size; without a mirror it fails', async () => {
	const play = (id: string, sizes: number[]): Pinned => ({
		kind: 'play',
		id,
		source: 'test',
		package: 'com.android.chrome',
		versionCode: 1,
		files: sizes.map((size, i) => ({ name: i ? `split${i}` : 'base', sha256: (i ? OTHER : HASH), size }))
	});
	const { net, calls } = fakeNet({
		[`https://mirror/android-apks/${HASH}.apk`]: ok({ 'content-length': '10' }),
		[`https://mirror/android-apks/${OTHER}.apk`]: ok({ 'content-length': '5' })
	});
	const pins = [play('whole', [10, 5]), play('resized', [10, 6]), play('base only', [10])];
	const results = await checkPins(pins, net, fast, 'https://mirror/');
	assert.deepEqual(
		results.map((r) => [r.pin.id, r.ok]),
		[['whole', true], ['resized', false], ['base only', true]]
	);
	assert.equal(results[0].detail, 'mirrored: 2 files at their pinned sizes');
	assert.match(results[1].detail, /the mirror lacks split1: 5 bytes at https:\/\/mirror\/android-apks\/b+\.apk, 6 pinned/);
	assert.ok(calls.every((c) => c.method === 'HEAD'), 'no file is downloaded');
	const [unchecked] = await checkPins([play('whole', [10])], net, fast, undefined);
	assert.deepEqual([unchecked.ok, unchecked.detail], [false, 'no mirror to check it on (MYBICOCCA_APK_MIRROR): the jobs download it from there only']);
	assert.match(formatResults([unchecked]), /- whole \(test\): Google Play com\.android\.chrome 1: no mirror/);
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
	assert.deepEqual([flaky.ok, tries], [true, 2]);
	assert.deepEqual([down.ok, down.detail], [false, 'fetch failed']);
});

test('a size that cannot be read fails the pin that pins one', async () => {
	const { net } = fakeNet({ 'https://h/quiet.dmg': ok() });
	const [result] = await checkPins([pin({ url: 'https://h/quiet.dmg', size: 10 })], net, fast);
	assert.deepEqual([result.ok, result.detail], [false, 'declares no size; 10 bytes expected']);
});

test('published lists are read as their formats are', () => {
	assert.equal(hashInSums(`${HASH}  linux/a.tar.bz2\n${OTHER} *linux/b.tar.bz2\n`, 'linux/b.tar.bz2'), OTHER);
	assert.equal(hashInSums(`${HASH}  linux/a.tar.bz2\n`, 'linux/a.tar'), undefined);
	assert.deepEqual(packageEntry(`Filename: a.deb\nSize: 5\nSHA256: ${HASH.toUpperCase()}\n\nFilename: b.deb\n`, 'a.deb'), { sha256: HASH, size: 5 });
	assert.equal(packageEntry('Filename: a.deb\n', 'c.deb'), undefined);
});
