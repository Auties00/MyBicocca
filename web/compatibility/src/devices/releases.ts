// Older releases of desktop browsers, each pinned with its driver in releases.lock.json by version
// and SHA-256 (written by src/cli/lock.ts, which the weekly job runs): nothing is looked up at run time.
//   Chrome 113 and later   Chrome for Testing, installed by @puppeteer/browsers
//   Chrome before 113      the Chromium snapshot where the release branched, and its chromedriver;
//                          where that snapshot has features the release shipped without, Debian's
//                          build of the release and its driver, with the libraries they need of
//                          the same Debian release beside them (DEBIAN_CHROMIUM)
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
import { fileURLToPath } from 'node:url';
import { downloadPinned } from '../download.ts';
import { z } from 'zod';
import type { OldBrowser } from '../config/support.ts';
import { Unsupported } from './device.ts';

/** A browser or driver that @puppeteer/browsers has the address of, and unpacks. */
export const PuppeteerArtifact = z.object({
	source: z.enum(['chrome', 'chromium', 'chromedriver', 'firefox']),
	buildId: z.string(),
	sha256: z.string()
});
export type PuppeteerArtifact = z.infer<typeof PuppeteerArtifact>;
/** One more archive of an artifact, unpacked into the same folder. */
const Part = z.object({ url: z.string(), sha256: z.string() });
/** A browser or driver downloaded from its own address; `path` is the executable inside the archive. */
const UrlArtifact = z.object({
	url: z.string(),
	sha256: z.string(),
	path: z.string(),
	/** The packages it links to that the runner lacks (a Debian build's libraries), unpacked beside it. */
	with: z.array(Part).optional(),
	/**
	 * Folders of the install searched first for its libraries: it is then started through a launcher
	 * that puts them on LD_LIBRARY_PATH, so that nothing is installed into the system.
	 */
	libraryPath: z.array(z.string()).optional()
});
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

export const LOCK_FILE = fileURLToPath(new URL('./desktop/releases.lock.json', import.meta.url));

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

/**
 * Chrome releases taken from Debian's build instead of a Chromium snapshot, by major version. The
 * snapshot where 109 branched draws oklch() and color-mix() and, through its field-trial testing
 * config, the popover attribute: Chrome 109 shipped with none of them, and neither does Debian's
 * 109.0.5414.119. Each comes with the packages of its own Debian release (bullseye) that it, its
 * chromedriver or those packages link to and that neither the runner has nor provisioning installs
 * (`linuxPackages`), as `name=version`; all of them are downloaded from snapshot.debian.org
 * (src/pins/lock.ts). PulseAudio's are beside it, not installed: no other browser is to find them.
 */
export const DEBIAN_CHROMIUM: Readonly<
	Record<number, { version: string; libraries: readonly string[] }>
> = {
	109: {
		version: '109.0.5414.119-1~deb11u1',
		libraries: [
			'libasyncns0=0.8-6+b2',
			'libatomic1=10.2.1-6',
			'libdouble-conversion3=3.1.5-6.1',
			'libevent-2.1-7=2.1.12-stable-1',
			'libflac8=1.3.3-2+deb11u2',
			'libjpeg62-turbo=1:2.0.6-4',
			'libjsoncpp24=1.9.4-4',
			'libminizip1=1.1-8+deb11u1',
			'libnsl2=1.3.0-2',
			'libogg0=1.3.4-0.1',
			'libopenjp2-7=2.4.0-3',
			'libopus0=1.3.1-0.1',
			'libpulse0=14.2-2',
			'libre2-9=20210201+dfsg-1',
			'libsndfile1=1.0.31-2+deb11u2',
			'libtirpc3=1.3.1-1+deb11u1',
			'libvorbis0a=1.3.7-1',
			'libvorbisenc2=1.3.7-1',
			'libwebp6=0.6.1-2.1+deb11u2',
			'libwebpdemux2=0.6.1-2.1+deb11u2',
			'libwoff1=1.0.2-1+b1',
			'libwrap0=7.6.q-31',
			'libxnvctrl0=470.239.06-1',
			'libxslt1.1=1.1.34-4+deb11u1'
		]
	}
};

/** Where Debian's amd64 packages keep their libraries (libpulse one of its own), inside the folder they are unpacked into. */
export const DEBIAN_LIBRARY_PATH = [
	'usr/lib/x86_64-linux-gnu',
	'lib/x86_64-linux-gnu',
	'usr/lib/x86_64-linux-gnu/pulseaudio'
];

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
): 'chrome-for-testing' | 'chromium' | 'debian' | 'firefox' | 'image' | 'package' {
	if (browser === 'firefox') return 'firefox';
	if (browser === 'chrome')
		return major >= 113 ? 'chrome-for-testing' : major in DEBIAN_CHROMIUM ? 'debian' : 'chromium';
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
