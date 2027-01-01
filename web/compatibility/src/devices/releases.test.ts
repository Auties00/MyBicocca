import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import https from 'node:https';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WrongHash } from '../download.ts';
import { Unsupported } from './device.ts';
import { byVersion, googleMd5 } from '../pins/lock.ts';
import { geckodriverFor } from '../config/geckodriver.ts';
import { spawnSync } from 'node:child_process';
import { crc32 } from 'node:zlib';
import { DEBIAN_CHROMIUM, isPuppeteer, readLock, sourceFor, type Lock } from '../config/releases.ts';
import { installArtifact, launcher, resolveChromedriver, resolveRelease, treeHash } from './releases.ts';

const lock: Lock = {
	linux: {
		chrome: {
			'91': {
				version: '91.0.4472.0',
				browser: { source: 'chromium', buildId: '870763', sha256: 'a'.repeat(64) },
				driver: {
					url: 'https://x/chromedriver_linux64.zip',
					sha256: 'b'.repeat(64),
					path: 'chromedriver_linux64/chromedriver'
				}
			}
		},
		msedge: {
			'109': {
				version: '109.0.1518.70',
				image: 'selenium/standalone-edge@sha256:' + 'c'.repeat(64)
			}
		}
	}
};

describe('releases', () => {
	it('finds a pinned release', () => {
		const release = resolveRelease(lock, 'chrome', 91);
		assert.equal(release.version, '91.0.4472.0');
		assert.ok('browser' in release && isPuppeteer(release.browser) && !isPuppeteer(release.driver));
		const edge = resolveRelease(lock, 'msedge', 109);
		assert.ok('image' in edge && /@sha256:/.test(edge.image));
	});

	it('says how to pin a release that is missing, and why old Edge cannot run', () => {
		assert.throws(() => resolveRelease(lock, 'firefox', 115), /lock\.ts firefox:115/);
		assert.throws(() => resolveRelease(lock, 'chrome', 91, 'mac'), /not in releases\.lock\.json/);
		assert.throws(
			() => resolveRelease(lock, 'msedge', 103),
			(error: Error) => {
				assert.ok(error instanceof Unsupported, 'a skip, not a failure');
				assert.match(error.message, /no driver or image/);
				return true;
			}
		);
	});

	it('starts an install that brings its libraries with them first on its library path', {
		skip: process.platform === 'win32' && 'needs a POSIX shell'
	}, () => {
		const folder = mkdtempSync(join(tmpdir(), "launch it's "));
		try {
			const program = join(folder, 'program');
			writeFileSync(program, '#!/bin/sh\nprintf "%s|" "$LD_LIBRARY_PATH" "$@"\n', { mode: 0o755 });
			const launch = join(folder, 'launch');
			writeFileSync(launch, launcher(program, [join(folder, 'a'), join(folder, 'b')]), { mode: 0o755 });
			const run = (env: NodeJS.ProcessEnv) =>
				spawnSync(launch, ['one', 'two words', "it's"], { encoding: 'utf8', env }).stdout;
			assert.equal(run({}), `${folder}/a:${folder}/b|one|two words|it's|`);
			assert.equal(run({ LD_LIBRARY_PATH: '/x' }), `${folder}/a:${folder}/b:/x|one|two words|it's|`);
		} finally {
			rmSync(folder, { recursive: true, force: true });
		}
	});

	it('takes each release from where it is published', () => {
		assert.equal(sourceFor('chrome', 112), 'chromium');
		assert.equal(sourceFor('chrome', 91), 'chromium');
		assert.equal(sourceFor('chrome', 109), 'debian');
		assert.equal(sourceFor('chrome', 113), 'chrome-for-testing');
		assert.equal(sourceFor('msedge', 104), 'image');
		assert.equal(sourceFor('msedge', 119), 'image');
		assert.equal(sourceFor('msedge', 120), 'package');
		assert.equal(sourceFor('firefox', 115), 'firefox');
		assert.throws(() => sourceFor('msedge', 100));
	});

	it('pairs Firefox with the geckodriver of its time', () => {
		assert.equal(geckodriverFor(115), '0.35.0');
		assert.equal(geckodriverFor(127), '0.35.0');
		assert.equal(geckodriverFor(128), '0.37.1');
		assert.equal(geckodriverFor(110), '0.33.0');
	});

	it('sorts versions by their numbers', () => {
		assert.deepEqual(['115.10.0esr', '115.9.1esr', '115.47.0esr'].sort(byVersion), [
			'115.9.1esr',
			'115.10.0esr',
			'115.47.0esr'
		]);
	});

	it('refuses a lockfile entry with neither an image nor a browser and a driver', () => {
		const folder = mkdtempSync(join(tmpdir(), 'lock-'));
		try {
			const file = join(folder, 'releases.lock.json');
			writeFileSync(file, JSON.stringify({ linux: { chrome: { '120': { version: '120.0.1' } } } }));
			assert.throws(() => readLock(file), /releases\.lock\.json:/);
		} finally {
			rmSync(folder, { recursive: true, force: true });
		}
	});

	it('keeps a lockfile where every entry can be installed', () => {
		const checked = readLock();
		const entries = Object.entries(checked.linux ?? {}).flatMap(([browser, majors]) =>
			Object.entries(majors!).map(([major, release]) => ({ browser, major, release }))
		);
		assert.ok(entries.length > 0);
		for (const { browser, major, release } of entries) {
			const name = `${browser} ${major}`;
			assert.ok(release.version.startsWith(major + '.'), `${name}: ${release.version}`);
			if (browser === 'chromedriver') {
				assert.ok(release.driver && isPuppeteer(release.driver), name);
				assert.match(release.driver.sha256, /^[0-9a-f]{64}$/, name);
				continue;
			}
			if (release.image) {
				assert.match(release.image, /^selenium\/standalone-edge@sha256:[0-9a-f]{64}$/, name);
				assert.ok(Number(major) < 120, `${name}: images only where no driver is published`);
				continue;
			}
			for (const artifact of [release.browser!, release.driver!]) {
				assert.match(artifact.sha256, /^[0-9a-f]{64}$/, name);
				if (isPuppeteer(artifact)) continue;
				assert.match(artifact.url, /^https:\/\//, name);
				for (const part of artifact.with ?? []) {
					assert.match(part.sha256, /^[0-9a-f]{64}$/, name);
					assert.match(part.url, /^https:\/\/snapshot\.debian\.org\/archive\//, name);
				}
				assert.equal(!!artifact.with?.length, !!artifact.libraryPath?.length, `${name}: packages beside it go with a library path`);
			}
			if (browser === 'chrome' && Number(major) in DEBIAN_CHROMIUM) {
				// Debian's build: the browser with chromium-common and every library, the driver with the libraries.
				const libraries = DEBIAN_CHROMIUM[Number(major)]!.libraries.length;
				assert.equal(release.version, DEBIAN_CHROMIUM[Number(major)]!.version.replace(/-[^-]+$/, ''), name);
				assert.equal((release.browser as { with: unknown[] }).with.length, libraries + 1, name);
				assert.equal((release.driver as { with: unknown[] }).with.length, libraries, name);
			}
			assert.equal(
				sourceFor(browser as 'chrome', Number(major)) === 'chromium',
				release.browser!.hasOwnProperty('source') &&
					(release.browser as { source: string }).source === 'chromium',
				name
			);
		}
	});
});

describe('the lockfile and the matrix', () => {
	it('pins every old release the matrix asks for', async () => {
		const { targets } = await import('../config/matrix.ts');
		const checked = readLock();
		const missing = targets
			.filter((t) => t.kind === 'old')
			.filter((t) => {
				try {
					resolveRelease(checked, t.browser as 'chrome', t.old);
					return false;
				} catch {
					return true;
				}
			})
			.map((t) => t.id);
		assert.deepEqual(missing, [], 'run node src/cli/lock.ts --matrix');
	});

	it('pins chromedriver by Chromium milestone for Brave, Vivaldi and Opera, and fails on one missing', () => {
		const driver = resolveChromedriver(readLock(), 158);
		assert.ok(
			isPuppeteer(driver) && driver.source === 'chromedriver' && driver.buildId.startsWith('158.')
		);
		assert.throws(() => resolveChromedriver(readLock(), 40), /lock\.ts chromedriver:40/);
	});

	it('reads the MD5 Google Cloud Storage declares', () => {
		assert.equal(
			googleMd5('crc32c=AAAAAA==,md5=1B2M2Y8AsgTpgAmY7PhCfg=='),
			'1B2M2Y8AsgTpgAmY7PhCfg=='
		);
		assert.equal(googleMd5('crc32c=AAAAAA=='), undefined);
		assert.equal(googleMd5(null), undefined);
	});

	it('hashes a whole install, so that a changed file is seen', () => {
		const root = mkdtempSync(join(tmpdir(), 'ci-tree-'));
		try {
			mkdirSync(join(root, 'bin'));
			writeFileSync(join(root, 'bin', 'browser'), 'one');
			const first = treeHash(root);
			assert.equal(treeHash(root), first);
			// Firefox's policies.json, written by provisioning beside a checked install, is not part of it.
			mkdirSync(join(root, 'distribution'));
			writeFileSync(join(root, 'distribution', 'policies.json'), '{}');
			assert.equal(treeHash(root), first);
			writeFileSync(join(root, 'bin', 'browser'), 'two');
			assert.notEqual(treeHash(root), first);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

/** A zip of one file, stored as it is. */
function zipOf(name: string, text: string): Buffer {
	const [path, data] = [Buffer.from(name), Buffer.from(text)];
	// Version, flags, method, time, date, checksum, sizes, the name's length.
	const about = Buffer.alloc(26);
	about.writeUInt16LE(10, 0);
	about.writeUInt32LE(crc32(data), 10);
	about.writeUInt32LE(data.length, 14);
	about.writeUInt32LE(data.length, 18);
	about.writeUInt16LE(path.length, 22);
	const local = Buffer.concat([Buffer.from('PK\x03\x04'), about, path, data]);
	const central = Buffer.concat([Buffer.from('PK\x01\x02'), Buffer.alloc(2), about, Buffer.alloc(14), path]);
	const end = Buffer.alloc(18);
	end.writeUInt16LE(1, 4);
	end.writeUInt16LE(1, 6);
	end.writeUInt32LE(central.length, 8);
	end.writeUInt32LE(local.length, 12);
	return Buffer.concat([local, central, Buffer.from('PK\x05\x06'), end]);
}

it('a browser @puppeteer/browsers installs comes through the suite’s own download, with its limits', async (t) => {
	const zip = zipOf('chromedriver-linux64/chromedriver', 'a driver');
	const cache = mkdtempSync(join(tmpdir(), 'releases-'));
	const asked: string[] = [];
	const { request } = https;
	https.request = () => {
		throw Error('@puppeteer/browsers downloads by itself');
	};
	syncBuiltinESMExports();
	t.mock.method(globalThis, 'fetch', async (url: string) => {
		asked.push(url);
		return new Response(new Uint8Array(zip));
	});
	t.mock.method(console, 'log', () => {});
	t.mock.method(console, 'warn', () => {});
	const artifact = (bytes: string | Buffer) => ({ source: 'chromedriver' as const, buildId: '120.0.1.2', sha256: createHash('sha256').update(bytes).digest('hex') });
	try {
		await assert.rejects(installArtifact(artifact('another file'), cache), (error: Error) => error instanceof WrongHash && /is pinned/.test(error.message));
		const file = await installArtifact(artifact(zip), cache);
		assert.equal(readFileSync(file, 'utf8'), 'a driver');
		assert.equal(asked.length, 2);
		assert.match(asked[1]!, /^https:\/\/storage\.googleapis\.com\/.*\/120\.0\.1\.2\/linux64\/chromedriver-linux64\.zip$/);
		assert.deepEqual(readdirSync(join(cache, 'chromedriver')).filter((name) => name.endsWith('.zip')), [], 'the archive is not kept');
		await installArtifact(artifact(zip), cache);
		assert.equal(asked.length, 2, 'what is installed is not downloaded again');
		writeFileSync(file, 'changed');
		assert.equal(readFileSync(await installArtifact(artifact(zip), cache), 'utf8'), 'a driver');
		assert.equal(asked.length, 3);
	} finally {
		https.request = request;
		syncBuiltinESMExports();
		rmSync(cache, { recursive: true, force: true });
	}
});
