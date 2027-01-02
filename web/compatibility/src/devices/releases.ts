// Older releases of desktop browsers, each pinned with its driver in releases.lock.json by version
// and SHA-256 (written by src/cli/lock.ts, which the weekly job runs): nothing is looked up at run time.
//   Chrome 113 and later   Chrome for Testing, installed by @puppeteer/browsers
//   Chrome before 113      the Chromium snapshot where the release branched, and its chromedriver;
//                          where that snapshot has features the release shipped without, Debian's
//                          build of the release and its driver, with the libraries they need of
//                          the same Debian release beside them (config/releases.ts DEBIAN_CHROMIUM)
//   Firefox                archive.mozilla.org, installed by @puppeteer/browsers, and the geckodriver of its time
//   Edge 120 and later     packages.microsoft.com's package, and msedgedriver.microsoft.com's driver
//   Edge 104 to 119        Selenium's image, pinned by digest: no driver for them is published anymore
// Old releases run on the Linux runners.
import {
	Browser as Puppeteer,
	BrowserPlatform,
	computeExecutablePath,
	getDownloadUrl,
	install,
	uninstall
} from '@puppeteer/browsers';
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
import { downloadPinned } from '../download.ts';
import { isPuppeteer, OLDEST_EDGE, type Artifact, type Lock, type PuppeteerArtifact, type Release } from '../config/releases.ts';
import type { OldBrowser } from '../config/support.ts';
import { Unsupported } from './device.ts';

/** The pinned chromedriver for a Chromium milestone (Brave, Vivaldi, Opera), or why there is none. */
export function resolveChromedriver(lock: Lock, milestone: number, platform = 'linux'): Artifact {
	const driver = lock[platform]?.chromedriver?.[String(milestone)]?.driver;
	if (!driver)
		throw Error(
			`chromedriver ${milestone} on ${platform} is not in releases.lock.json: run node src/cli/lock.ts chromedriver:${milestone}`
		);
	return driver;
}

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

/** A shell word holding the text as it is. */
const quoted = (text: string) => "'" + text.replaceAll("'", "'\\''") + "'";

/**
 * The launcher of an install that brings its own libraries: a script that puts them first on
 * LD_LIBRARY_PATH and runs the executable with every argument. The browser's helpers, and the
 * browser chromedriver starts, inherit that environment.
 */
export function launcher(executable: string, libraries: readonly string[]): string {
	return [
		'#!/bin/sh',
		`LD_LIBRARY_PATH=${libraries.map(quoted).join(':')}\${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}`,
		'export LD_LIBRARY_PATH',
		`exec ${quoted(executable)} "$@"`,
		''
	].join('\n');
}

/** The libraries an executable links to that cannot be found with an environment, as ldd names them. */
function missingLibraries(executable: string, env: NodeJS.ProcessEnv): string[] {
	const done = spawnSync('ldd', [executable], { encoding: 'utf8', env });
	if (done.error) throw done.error;
	return [...done.stdout.matchAll(/^\s*(\S+) => not found/gm)].map((m) => m[1]!);
}

/**
 * Installed by @puppeteer/browsers from the archive downloaded here: it unpacks one that lies in its
 * place, and its own download waits without end for a server that brings nothing.
 */
async function installPuppeteer(
	options: { browser: Puppeteer; buildId: string; platform: BrowserPlatform; cacheDir: string },
	sha256: string
) {
	if (!existsSync(computeExecutablePath(options))) {
		const url = getDownloadUrl(options.browser, options.platform, options.buildId).href;
		const archive = `${options.buildId}-${decodeURIComponent(url).split('/').pop()}`;
		await downloadPinned(url, sha256, join(options.cacheDir, options.browser, archive));
	}
	return install({ ...options, expectedHash: sha256 });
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
		let installed = await installPuppeteer(options, artifact.sha256);
		const marker = installed.path + '.ci-tree';
		if (existsSync(marker) && !intact(installed.path, marker)) {
			console.warn(`${installed.path} changed since it was installed: installing it again`);
			await uninstall(options);
			rmSync(marker, { force: true });
			installed = await installPuppeteer(options, artifact.sha256);
		}
		if (!existsSync(marker)) writeFileSync(marker, treeHash(installed.path));
		return installed.executablePath;
	}
	const parts = [artifact, ...(artifact.with ?? [])];
	// Named by every archive's hash: another set of packages is another install.
	const key = artifact.with?.length
		? createHash('sha256')
				.update(parts.map((p) => p.sha256).join('\n'))
				.digest('hex')
		: artifact.sha256;
	const folder = join(cacheDir, 'pinned', key.slice(0, 16));
	const files = join(folder, 'files');
	const marker = join(folder, '.unpacked');
	if (!intact(files, marker)) {
		rmSync(folder, { recursive: true, force: true });
		for (const part of parts) {
			const archive = await downloadPinned(
				part.url,
				part.sha256,
				join(folder, 'archive', decodeURIComponent(basename(new URL(part.url).pathname)))
			);
			unpack(archive, files);
		}
		rmSync(join(folder, 'archive'), { recursive: true, force: true });
		writeFileSync(marker, treeHash(files));
	}
	const executable = join(files, artifact.path);
	if (!artifact.libraryPath?.length) return executable;
	const libraries = artifact.libraryPath.map((path) => join(files, path));
	const missing = missingLibraries(executable, {
		...process.env,
		LD_LIBRARY_PATH: [...libraries, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':')
	});
	if (missing.length)
		throw Error(
			`${artifact.url}: ${artifact.path} links to ${missing.join(', ')}, which neither this machine nor the packages pinned with it in releases.lock.json carry`
		);
	// Written on every use, from the checked files: it is not part of what was downloaded.
	const launch = join(folder, 'launch');
	writeFileSync(launch, launcher(executable, libraries), { mode: 0o755 });
	return launch;
}
