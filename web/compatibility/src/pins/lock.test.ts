// Which build of an old browser is pinned: the last of its major, as its publisher lists it.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { pin } from './lock.ts';

/** The publishers' answers, by the end of the address; anything else is a file to hash, or a driver. */
function answers(t: TestContext, pages: Record<string, string>) {
	const asked: string[] = [];
	t.mock.method(globalThis, 'fetch', async (url: string) => {
		asked.push(url);
		return new Response(Object.entries(pages).find(([end]) => url.endsWith(end))?.[1] ?? 'driver');
	});
	return asked;
}
const HASH = 'a'.repeat(64);
const OTHER = 'b'.repeat(64);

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
