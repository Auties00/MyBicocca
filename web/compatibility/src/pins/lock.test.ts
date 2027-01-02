// Which build of an old browser is pinned: the last of its major, as its publisher lists it.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { hashOf, pin } from './lock.ts';
import type { Net } from './net.ts';

/** The publishers' answers, by the end of the address; anything else is a file to hash, or a driver. */
function answers(t: TestContext, pages: Record<string, string>) {
	const asked: string[] = [];
	t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
		assert.ok(init?.signal, `${url} is asked with a time limit`);
		asked.push(url);
		return new Response(Object.entries(pages).find(([end]) => url.endsWith(end))?.[1] ?? 'driver');
	});
	return asked;
}
const HASH = 'a'.repeat(64);
const OTHER = 'b'.repeat(64);

test('an archive is hashed once it is the one its server and its list name, and has the time a whole browser takes', async (t) => {
	const archive = 'a whole browser';
	const digest = (algorithm: string, encoding: 'hex' | 'base64') => createHash(algorithm).update(archive).digest(encoding);
	const serving = (headers: Record<string, string> = {}, status = 200): Net => ({ fetch: async () => new Response(archive, { status, headers }), page: () => Promise.reject(Error('no page is asked for')) });
	const limits = t.mock.method(AbortSignal, 'timeout');
	const md5 = { 'x-goog-hash': `crc32c=AAAAAA==,md5=${digest('md5', 'base64')}` };
	assert.equal(await hashOf(serving(md5), 'https://h/browser.zip', digest('sha1', 'hex')), digest('sha256', 'hex'));
	assert.deepEqual(limits.mock.calls.map((call) => call.arguments), [[15 * 60_000]]);
	await assert.rejects(hashOf(serving({ 'x-goog-hash': 'md5=1B2M2Y8AsgTpgAmY7PhCfg==' }), 'https://h/browser.zip'), /MD5 .* but the server declares 1B2M2Y8AsgTpgAmY7PhCfg==/);
	await assert.rejects(hashOf(serving(), 'https://h/browser.zip', 'f'.repeat(40)), /SHA-1 .* but it is listed as f{40}/);
	await assert.rejects(hashOf(serving({}, 404), 'https://h/browser.zip'), /https:\/\/h\/browser\.zip: HTTP 404/);
});

test('Firefox: the last release of the major, by its numbers', async (t) => {
	answers(t, {
		'/releases/': ['116.0', '116.0.10', '116.0.2', '116.0.3', '117.0'].map((v) => `<a href="/pub/firefox/releases/${v}/">${v}/</a>`).join('\n'),
		'/116.0.10/SHA256SUMS': `${HASH}  linux-x86_64/en-US/firefox-116.0.10.tar.bz2\n`,
		'/116.0/SHA256SUMS': `${OTHER}  linux-x86_64/en-US/firefox-116.0.tar.bz2\n`
	});
	const release = await pin('firefox', 116);
	assert.equal(release.version, '116.0.10');
	assert.deepEqual('browser' in release && release.browser, { source: 'firefox', buildId: 'stable_116.0.10', sha256: HASH });
});

test('Edge: the newest package of the major, by its numbers', async (t) => {
	const packaged = (version: string, sha256: string) =>
		`Package: microsoft-edge-stable\nVersion: ${version}\nFilename: pool/edge_${version}.deb\nSHA256: ${sha256}`;
	const asked = answers(t, {
		'/Packages': [packaged('150.0.10.5-1', HASH), packaged('150.0.9.70-1', OTHER), packaged('150.0.10.2-1', OTHER), packaged('151.0.1.1-1', OTHER)].join('\n\n')
	});
	const release = await pin('msedge', 150);
	assert.equal(release.version, '150.0.10.5');
	assert.equal('browser' in release && release.browser.sha256, HASH);
	assert.ok(asked.includes('https://msedgedriver.microsoft.com/150.0.10.5/edgedriver_linux64.zip'), 'the driver of the same build');
});
