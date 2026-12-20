// Older releases of desktop browsers, each pinned with its driver in releases.lock.json by version
// and SHA-256 (written by src/cli/lock.ts, which the weekly job runs): nothing is looked up at run time.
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
	existsSync,
	lstatSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	readlinkSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { downloadPinned } from '../../download.ts';
import { z } from 'zod';
import type { OldBrowser } from '../../config/support.ts';
import { Unsupported } from '../device.ts';

/** A browser or driver that @puppeteer/browsers downloads, checking the archive's hash. */
export const PuppeteerArtifact = z.object({
	source: z.enum(['chrome', 'chromium', 'chromedriver', 'firefox']),
	buildId: z.string(),
	sha256: z.string()
});
export type PuppeteerArtifact = z.infer<typeof PuppeteerArtifact>;
/** A browser or driver downloaded from its own address; `path` is the executable inside the archive. */
const UrlArtifact = z.object({ url: z.string(), sha256: z.string(), path: z.string() });
const Artifact = z.union([PuppeteerArtifact, UrlArtifact]);
export type Artifact = z.infer<typeof Artifact>;

/** An old release of a browser: Selenium's image that carries it (Edge 104–119), or the browser and the driver of its time. */
const Release = z.union([
	z.object({
		version: z.string(),
		/** A Selenium image `name@sha256:…`. */
		image: z.string(),
		/** The image's tag when it was pinned, for people. */
		tag: z.string().optional()
	}),
	z.object({ version: z.string(), browser: Artifact, driver: Artifact })
]);
export type Release = z.infer<typeof Release>;

/** Chrome for Testing's chromedriver for a Chromium milestone. */
const Chromedriver = z.object({ version: z.string(), driver: Artifact });
export type Chromedriver = z.infer<typeof Chromedriver>;

/**
 * Old releases by platform, browser and major version, and `chromedriver` by Chromium milestone
 * alone: the driver of Brave, Vivaldi and Opera, matched to the engine each is built on.
 */
const Lock = z.record(
	z.string(),
	z.object({
		chrome: z.record(z.string(), Release).optional(),
		firefox: z.record(z.string(), Release).optional(),
		msedge: z.record(z.string(), Release).optional(),
		chromedriver: z.record(z.string(), Chromedriver).optional()
	})
);
export type Lock = z.infer<typeof Lock>;

export const LOCK_FILE = fileURLToPath(new URL('./releases.lock.json', import.meta.url));

/** The lockfile, checked: an entry of the wrong shape fails here, naming it. */
export function readLock(file = LOCK_FILE): Lock {
	const parsed = Lock.safeParse(JSON.parse(readFileSync(file, 'utf8')));
	if (!parsed.success) throw Error(`${file}: ${z.prettifyError(parsed.error)}`);
	return parsed.data;
}

/** The pinned chromedriver for a Chromium milestone (Brave, Vivaldi, Opera), or why there is none. */
export function resolveChromedriver(lock: Lock, milestone: number, platform = 'linux'): Artifact {
	const driver = lock[platform]?.chromedriver?.[String(milestone)]?.driver;
	if (!driver)
		throw Error(
			`chromedriver ${milestone} on ${platform} is not in releases.lock.json: run node src/cli/lock.ts chromedriver:${milestone}`
		);
	return driver;
}

/** The oldest Edge any published driver or image drives. */
const OLDEST_EDGE = 104;

/** The pinned release of a browser's major version, or why there is none. */
export function resolveRelease(
	lock: Lock,
	browser: OldBrowser,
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
			`${browser} ${major} on ${platform} is not in releases.lock.json: run node src/cli/lock.ts ${browser}:${major}`
		);
	return release;
}

/** How each release of a browser gets its files, by the rules in this file's head. */
export function sourceFor(
	browser: OldBrowser,
	major: number
): 'chrome-for-testing' | 'chromium' | 'firefox' | 'image' | 'package' {
	if (browser === 'firefox') return 'firefox';
	if (browser === 'chrome') return major >= 113 ? 'chrome-for-testing' : 'chromium';
	if (major < OLDEST_EDGE) throw new Unsupported(`Edge ${major} cannot be driven`);
	return major < 120 ? 'image' : 'package';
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

/**
 * Folders an install may gain after it was checked, left out of its hash: Firefox reads its
 * policies.json from `distribution/` beside it, which provisioning writes there each run.
 */
const UNHASHED = new Set(['distribution']);

/**
 * A hash of a folder's whole content: every file's path and bytes, and every link's target, in a
 * fixed order. Kept beside an install when it is made from a checked archive, and compared on every
 * later use, so that a cached install changed since (a broken cache, a tampered file) is made again.
 */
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
		const archive = await downloadPinned(
			artifact.url,
			artifact.sha256,
			join(folder, 'archive', basename(new URL(artifact.url).pathname))
		);
		unpack(archive, files);
		rmSync(join(folder, 'archive'), { recursive: true, force: true });
		writeFileSync(marker, treeHash(files));
	}
	return join(files, artifact.path);
}
