// Older releases of desktop browsers, each pinned with its driver in releases.lock.json by version
// and SHA-256 (written by lock.ts, which the weekly job runs): nothing is looked up at run time.
//   Chrome 113 and later   Chrome for Testing, through @puppeteer/browsers
//   Chrome before 113      the Chromium snapshot where the release branched, and its chromedriver
//   Firefox                archive.mozilla.org through @puppeteer/browsers, and the geckodriver of its time
//   Edge 120 and later     packages.microsoft.com's package, and msedgedriver.microsoft.com's driver
//   Edge 104 to 119        Selenium's image, pinned by digest: no driver for them is published anymore
// Old releases run on the Linux runners.
import { install, uninstall, Browser as Puppeteer, BrowserPlatform } from '@puppeteer/browsers';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
	createWriteStream,
	existsSync,
	lstatSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	readlinkSync,
	renameSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import { basename, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { Unsupported } from '../device.ts';

/** A browser or driver that @puppeteer/browsers downloads, checking the archive's hash. */
export interface PuppeteerArtifact {
	source: 'chrome' | 'chromium' | 'chromedriver' | 'firefox';
	buildId: string;
	sha256: string;
}
/** A browser or driver downloaded from its own address; `path` is the executable inside the archive. */
export interface UrlArtifact {
	url: string;
	sha256: string;
	path: string;
}
export type Artifact = PuppeteerArtifact | UrlArtifact;

export interface Release {
	/** The browser's full version. */
	version: string;
	browser?: Artifact;
	driver?: Artifact;
	/** A Selenium image `name@sha256:…`, which carries browser and driver (Edge 104–119). */
	image?: string;
	/** The image's tag when it was pinned, for people. */
	tag?: string;
}

export type LockBrowser = 'chrome' | 'firefox' | 'msedge';
/**
 * Old releases by browser and major version, and `chromedriver` by Chromium milestone alone: the
 * driver of Brave, Vivaldi and Opera, matched to the engine each is built on.
 */
export type Lock = {
	[platform: string]: { [browser in LockBrowser | 'chromedriver']?: { [major: string]: Release } };
};

export const LOCK_FILE = fileURLToPath(new URL('./releases.lock.json', import.meta.url));

export function readLock(file = LOCK_FILE): Lock {
	return JSON.parse(readFileSync(file, 'utf8')) as Lock;
}

/** The pinned chromedriver for a Chromium milestone (Brave, Vivaldi, Opera), or why there is none. */
export function resolveChromedriver(lock: Lock, milestone: number, platform = 'linux'): Artifact {
	const driver = lock[platform]?.chromedriver?.[String(milestone)]?.driver;
	if (!driver)
		throw Error(
			`chromedriver ${milestone} on ${platform} is not in releases.lock.json: run node src/devices/desktop/lock.ts chromedriver:${milestone}`
		);
	return driver;
}

/** The oldest Edge any published driver or image drives. */
export const OLDEST_EDGE = 104;

/** The pinned release of a browser's major version, or why there is none. */
export function resolveRelease(
	lock: Lock,
	browser: LockBrowser,
	major: number,
	platform = 'linux'
): Release {
	if (browser === 'msedge' && major < OLDEST_EDGE)
		throw new Unsupported(
			`Edge ${major} cannot be driven: no driver or image exists before Edge ${OLDEST_EDGE}`
		);
	const release = lock[platform]?.[browser]?.[String(major)];
	if (!release)
		throw Error(
			`${browser} ${major} on ${platform} is not in releases.lock.json: run node src/devices/desktop/lock.ts ${browser}:${major}`
		);
	if (!release.image && !(release.browser && release.driver))
		throw Error(
			`${browser} ${major} in releases.lock.json has neither an image nor a browser and a driver`
		);
	return release;
}

/** How each release of a browser gets its files, by the rules in this file's head. */
export function sourceFor(
	browser: LockBrowser,
	major: number
): 'chrome-for-testing' | 'chromium' | 'firefox' | 'image' | 'package' {
	if (browser === 'firefox') return 'firefox';
	if (browser === 'chrome') return major >= 113 ? 'chrome-for-testing' : 'chromium';
	if (major < OLDEST_EDGE) throw new Unsupported(`Edge ${major} cannot be driven`);
	return major < 120 ? 'image' : 'package';
}

/** The geckodriver that supports a Firefox release: 0.35 below 128, 0.37 from it on. */
export function geckodriverFor(major: number): string {
	if (major < 115) return '0.33.0';
	return major < 128 ? '0.35.0' : '0.37.1';
}

export function isPuppeteer(artifact: Artifact): artifact is PuppeteerArtifact {
	return 'source' in artifact;
}

const PUPPETEER: Record<PuppeteerArtifact['source'], Puppeteer> = {
	chrome: Puppeteer.CHROME,
	chromium: Puppeteer.CHROMIUM,
	chromedriver: Puppeteer.CHROMEDRIVER,
	firefox: Puppeteer.FIREFOX
};

const PLATFORMS: Record<string, BrowserPlatform> = { linux: BrowserPlatform.LINUX };

/** Streams an address to a file, failing unless its SHA-256 is the one pinned. Returns the file. */
export async function download(url: string, sha256: string, folder: string): Promise<string> {
	const file = join(folder, basename(new URL(url).pathname));
	// A file kept from before is hashed again: it is used only if it is still the one pinned.
	if (existsSync(file)) {
		if (createHash('sha256').update(readFileSync(file)).digest('hex') === sha256.toLowerCase())
			return file;
		rmSync(file, { force: true });
	}
	mkdirSync(folder, { recursive: true });
	const response = await fetch(url);
	if (!response.ok || !response.body) throw Error(`${url}: HTTP ${response.status}`);
	const hash = createHash('sha256');
	const partial = file + '.partial';
	await pipeline(
		Readable.fromWeb(response.body as import('node:stream/web').ReadableStream),
		async function* (chunks: AsyncIterable<Buffer>) {
			for await (const chunk of chunks) {
				hash.update(chunk);
				yield chunk;
			}
		},
		createWriteStream(partial)
	);
	const actual = hash.digest('hex');
	if (actual !== sha256.toLowerCase()) {
		rmSync(partial, { force: true });
		throw Error(`${url}: SHA-256 ${actual}, but ${sha256} is pinned`);
	}
	renameSync(partial, file);
	return file;
}

function unpack(archive: string, into: string) {
	mkdirSync(into, { recursive: true });
	const [program, args] = archive.endsWith('.deb')
		? ['dpkg-deb', ['-x', archive, into]]
		: archive.endsWith('.zip') && process.platform !== 'win32'
			? ['unzip', ['-q', '-o', archive, '-d', into]]
			: ['tar', ['-xf', archive, '-C', into]];
	const done = spawnSync(program, args, { encoding: 'utf8' });
	if (done.error) throw done.error;
	if (done.status !== 0) throw Error(`${program} ${args.join(' ')}: ${done.stderr.trim()}`);
}

/** Installs one artifact into the cache folder (once) and returns its executable. */
/**
 * A hash of a folder's whole content: every file's path and bytes, and every link's target, in a
 * fixed order. Kept beside an install when it is made from a checked archive, and compared on every
 * later use, so that a cached install changed since (a broken cache, a tampered file) is made again.
 */
/**
 * Folders an install may gain after it was checked, left out of its hash: Firefox reads its
 * policies.json from `distribution/` beside it, which provisioning writes there each run.
 */
export const UNHASHED = new Set(['distribution']);

export function treeHash(root: string): string {
	const hash = createHash('sha256');
	const walk = (folder: string, prefix: string) => {
		for (const name of readdirSync(folder).sort()) {
			const path = join(folder, name);
			const relative = prefix + name;
			const stat = lstatSync(path);
			if (stat.isSymbolicLink()) hash.update(`L ${relative} ${readlinkSync(path)}\n`);
			else if (stat.isDirectory()) {
				if (!UNHASHED.has(name)) walk(path, relative + '/');
			} else {
				hash.update(`F ${relative} ${stat.size}\n`);
				hash.update(readFileSync(path));
			}
		}
	};
	walk(root, '');
	return hash.digest('hex');
}

/** Whether a folder still matches the hash kept for it when it was installed. */
function intact(folder: string, marker: string): boolean {
	return (
		existsSync(marker) &&
		existsSync(folder) &&
		readFileSync(marker, 'utf8').trim() === treeHash(folder)
	);
}

/** Installs one artifact into the cache folder (once, then checked) and returns its executable. */
export async function installArtifact(
	artifact: Artifact,
	cacheDir: string,
	platform = 'linux'
): Promise<string> {
	if (isPuppeteer(artifact)) {
		const options = {
			browser: PUPPETEER[artifact.source],
			buildId: artifact.buildId,
			platform: PLATFORMS[platform],
			cacheDir
		};
		let installed = await install({ ...options, expectedHash: artifact.sha256, retry: 3 });
		const marker = installed.path + '.ci-tree';
		if (existsSync(marker) && !intact(installed.path, marker)) {
			console.warn(`${installed.path} changed since it was installed: installing it again`);
			await uninstall(options);
			rmSync(marker, { force: true });
			installed = await install({ ...options, expectedHash: artifact.sha256, retry: 3 });
		}
		if (!existsSync(marker)) writeFileSync(marker, treeHash(installed.path));
		return installed.executablePath;
	}
	const folder = join(cacheDir, 'pinned', artifact.sha256.slice(0, 16));
	const files = join(folder, 'files');
	const marker = join(folder, '.unpacked');
	if (!intact(files, marker)) {
		rmSync(folder, { recursive: true, force: true });
		const archive = await download(artifact.url, artifact.sha256, join(folder, 'archive'));
		unpack(archive, files);
		rmSync(join(folder, 'archive'), { recursive: true, force: true });
		writeFileSync(marker, treeHash(files));
	}
	return join(files, artifact.path);
}
