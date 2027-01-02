// Pins older desktop releases in releases.lock.json: the newest build of each major version asked
// for, the driver of its time, and the SHA-256 of every archive, read from the publisher where it
// publishes one (Firefox's SHA256SUMS, Microsoft's package index, Docker Hub's digests) and hashed
// from the download where it does not (Chrome for Testing, Chromium snapshots, drivers; Debian's
// packages, checked against the SHA-1 snapshot.debian.org names each by). The weekly
// job runs it (src/cli/lock.ts) with the versions config/support.ts picks and opens a PR with the
// result.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { z } from 'zod';
import type { OldBrowser } from '../config/support.ts';
import { geckodriverFor } from '../config/geckodriver.ts';
import {
	DEBIAN_CHROMIUM,
	DEBIAN_LIBRARY_PATH,
	LOCK_FILE,
	sourceFor,
	type Chromedriver,
	type Lock,
	type Release
} from '../config/releases.ts';
import { HttpError } from '../download.ts';
import { readPackages, readSums } from './lists.ts';
import { ask, json, realNet, request, text, type Net } from './net.ts';

/** How long a browser's whole archive may take to come: hundreds of MB, hashed as they arrive. */
const ARCHIVE_MS = 15 * 60_000;

const exists = async (net: Net, url: string): Promise<boolean> => (await request(net, url, { method: 'HEAD' })).ok;

/** The MD5 Google Cloud Storage declares for an object (`x-goog-hash: crc32c=…,md5=…`), base64. */
export function googleMd5(header: string | null): string | undefined {
	return header?.match(/(?:^|,)\s*md5=([^,\s]+)/)?.[1];
}

/**
 * The SHA-256 of what an address serves, hashed as it streams. Where the server declares an MD5
 * (Google Cloud Storage: Chrome for Testing, Chromium snapshots), the download must match it too,
 * and so it must match the SHA-1 given for it (snapshot.debian.org's own name for each file).
 */
export async function hashOf(net: Net, url: string, sha1?: string): Promise<string> {
	const got = await ask(
		net,
		url,
		async (response) => {
			if (!response.ok || !response.body) return { refused: response.status } as const;
			const [sha256, md5, sha1sum] = ['sha256', 'md5', 'sha1'].map((algorithm) => createHash(algorithm));
			for await (const chunk of response.body) for (const hash of [sha256, md5, sha1sum]) hash.update(chunk);
			return { sha256: sha256.digest('hex'), md5: md5.digest('base64'), sha1: sha1sum.digest('hex'), declared: googleMd5(response.headers.get('x-goog-hash')) };
		},
		{},
		{ timeoutMs: ARCHIVE_MS }
	);
	if (got.refused !== undefined) throw new HttpError(url, got.refused);
	if (sha1 && sha1 !== got.sha1) throw Error(`${url}: SHA-1 ${got.sha1}, but it is listed as ${sha1}`);
	if (got.declared && got.declared !== got.md5) throw Error(`${url}: MD5 ${got.md5}, but the server declares ${got.declared}`);
	return got.sha256;
}

/** Sorts version strings by their numbers. */
export function byVersion(a: string, b: string): number {
	const [x, y] = [a, b].map((v) =>
		v
			.split(/[^\d]+/)
			.filter(Boolean)
			.map(Number)
	);
	for (let i = 0; i < Math.max(x!.length, y!.length); i++) {
		const d = (x![i] ?? 0) - (y![i] ?? 0);
		if (d) return d;
	}
	return 0;
}

const PerMilestone = z.object({ milestones: z.record(z.string(), z.object({ version: z.string() })) });

/** Chrome for Testing's newest version of a milestone. */
async function versionForTesting(net: Net, milestone: number): Promise<string> {
	const { milestones } = await json(net, 'https://googlechromelabs.github.io/chrome-for-testing/latest-versions-per-milestone.json', PerMilestone);
	const version = milestones[milestone]?.version;
	if (!version) throw Error(`Chrome for Testing has no ${milestone}`);
	return version;
}

async function chromeForTesting(net: Net, major: number): Promise<Release> {
	const version = await versionForTesting(net, major);
	const root = `https://storage.googleapis.com/chrome-for-testing-public/${version}/linux64`;
	return {
		version,
		browser: {
			source: 'chrome',
			buildId: version,
			sha256: await hashOf(net, `${root}/chrome-linux64.zip`)
		},
		driver: {
			source: 'chromedriver',
			buildId: version,
			sha256: await hashOf(net, `${root}/chromedriver-linux64.zip`)
		}
	};
}

const Milestones = z.array(z.object({ chromium_main_branch_position: z.number(), chromium_branch: z.string() }));

/** Before Chrome for Testing: the first snapshot, from where the release branched, that has both. */
async function chromiumSnapshot(net: Net, major: number): Promise<Release> {
	const [milestone] = await json(net, `https://chromiumdash.appspot.com/fetch_milestones?mstone=${major}`, Milestones);
	if (!milestone) throw Error(`chromiumdash knows no milestone ${major}`);
	const root = 'https://storage.googleapis.com/chromium-browser-snapshots/Linux_x64';
	const base = milestone.chromium_main_branch_position;
	for (let position = base; position < base + 80; position++) {
		const browser = `${root}/${position}/chrome-linux.zip`;
		const driver = `${root}/${position}/chromedriver_linux64.zip`;
		if (!(await exists(net, browser)) || !(await exists(net, driver))) continue;
		return {
			version: `${major}.0.${milestone.chromium_branch}.0`,
			browser: { source: 'chromium', buildId: String(position), sha256: await hashOf(net, browser) },
			driver: {
				url: driver,
				sha256: await hashOf(net, driver),
				path: 'chromedriver_linux64/chromedriver'
			}
		};
	}
	throw Error(`No Chromium snapshot with a chromedriver near ${base} (Chrome ${major})`);
}

const SNAPSHOT = 'https://snapshot.debian.org';

/** An address with the characters Debian's file names carry escaped (`~`, `+`, `:`). */
const escaped = (path: string) => path.replace(/[~+:]/g, (c) => encodeURIComponent(c));

const SnapshotVersions = z.object({ result: z.array(z.object({ binary_version: z.string(), source: z.string(), version: z.string() })) });
const SnapshotFiles = z.object({
	result: z.array(z.object({ architecture: z.string(), hash: z.string() })),
	fileinfo: z.record(z.string(), z.array(z.object({ archive_name: z.string(), first_seen: z.string(), path: z.string(), name: z.string() })))
});

/**
 * A Debian package's amd64 build (or its build for every architecture) on snapshot.debian.org: the
 * address in the archive that first carried it, and its SHA-256, checked against snapshot's SHA-1.
 */
export async function debianPackage(net: Net, name: string, version: string): Promise<{ url: string; sha256: string }> {
	const { result: versions } = await json(net, `${SNAPSHOT}/mr/binary/${encodeURIComponent(name)}/`, SnapshotVersions);
	const found = versions.find((v) => v.binary_version === version);
	if (!found) throw Error(`snapshot.debian.org has no ${name} ${version}`);
	const files = await json(
		net,
		`${SNAPSHOT}/mr/package/${encodeURIComponent(found.source)}/${encodeURIComponent(found.version)}/binfiles/${encodeURIComponent(name)}/${encodeURIComponent(version)}?fileinfo=1`,
		SnapshotFiles
	);
	const build =
		files.result.find((r) => r.architecture === 'amd64') ??
		files.result.find((r) => r.architecture === 'all');
	const seen = build && files.fileinfo[build.hash]?.toSorted((a, b) => a.first_seen.localeCompare(b.first_seen))[0];
	if (!build || !seen) throw Error(`snapshot.debian.org has no amd64 build of ${name} ${version}`);
	const url = `${SNAPSHOT}/archive/${seen.archive_name}/${seen.first_seen}${escaped(`${seen.path}/${seen.name}`)}`;
	return { url, sha256: await hashOf(net, url, build.hash) };
}

/** Debian's build of a Chrome release (DEBIAN_CHROMIUM): the browser and its driver, each with its libraries. */
async function debianChromium(net: Net, major: number): Promise<Release> {
	const release = DEBIAN_CHROMIUM[major];
	if (!release) throw Error(`DEBIAN_CHROMIUM names no Chrome ${major}`);
	const libraries = [];
	for (const spec of release.libraries) {
		const at = spec.indexOf('=');
		libraries.push(await debianPackage(net, spec.slice(0, at), spec.slice(at + 1)));
	}
	const browser = await debianPackage(net, 'chromium', release.version);
	const common = await debianPackage(net, 'chromium-common', release.version);
	const driver = await debianPackage(net, 'chromium-driver', release.version);
	return {
		version: release.version.replace(/-[^-]+$/, ''),
		browser: {
			...browser,
			path: 'usr/lib/chromium/chromium',
			with: [common, ...libraries],
			libraryPath: DEBIAN_LIBRARY_PATH
		},
		driver: {
			...driver,
			path: 'usr/bin/chromedriver',
			with: libraries,
			libraryPath: DEBIAN_LIBRARY_PATH
		}
	};
}

async function firefox(net: Net, major: number): Promise<Release> {
	const root = 'https://archive.mozilla.org/pub/firefox/releases';
	const listing = await text(net, `${root}/`);
	const releases = [...listing.matchAll(new RegExp(`>(${major}\\.[\\d.]*(?:esr)?)/<`, 'g'))]
		.map((m) => m[1]!)
		.sort(byVersion);
	// The last of that major: of its extended line where there is one.
	const release = releases.filter((r) => r.endsWith('esr')).at(-1) ?? releases.at(-1);
	if (!release) throw Error(`archive.mozilla.org has no Firefox ${major}`);
	const archive = `linux-x86_64/en-US/firefox-${release}.tar.${major >= 135 ? 'xz' : 'bz2'}`;
	const sha256 = readSums(await text(net, `${root}/${release}/SHA256SUMS`)).get(archive);
	if (!sha256) throw Error(`${release}/SHA256SUMS lists no ${archive}`);
	const gecko = geckodriverFor(major);
	const driver = `https://github.com/mozilla/geckodriver/releases/download/v${gecko}/geckodriver-v${gecko}-linux64.tar.gz`;
	return {
		version: release,
		browser: {
			source: 'firefox',
			buildId: (release.endsWith('esr') ? 'esr_' : 'stable_') + release,
			sha256
		},
		driver: { url: driver, sha256: await hashOf(net, driver), path: 'geckodriver' }
	};
}

const Tags = z.object({ results: z.array(z.object({ name: z.string(), digest: z.string() })) });

async function seleniumEdge(net: Net, major: number): Promise<Release> {
	const repository = 'selenium/standalone-edge';
	const { results } = await json(net, `https://hub.docker.com/v2/repositories/${repository}/tags?page_size=100&name=${major}.0`, Tags);
	// The newest build of the image for that release, and the full version it carries.
	const tags = results
		.filter((t) => new RegExp(`^${major}\\.0-\\d{8}$`).test(t.name))
		.sort((a, b) => byVersion(a.name, b.name));
	const newest = tags.at(-1) ?? results.find((t) => t.name === `${major}.0`);
	if (!newest) throw Error(`Docker Hub has no ${repository} for Edge ${major}`);
	const full = results.find(
		(t) => t.digest === newest.digest && new RegExp(`^${major}\\.0\\.\\d+\\.\\d+(-|$)`).test(t.name)
	);
	return {
		version: full?.name.split('-')[0] ?? `${major}.0`,
		image: `${repository}@${newest.digest}`,
		tag: newest.name
	};
}

async function edgePackage(net: Net, major: number): Promise<Release> {
	const root = 'https://packages.microsoft.com/repos/edge';
	const newest = readPackages(await text(net, `${root}/dists/stable/main/binary-amd64/Packages`))
		.flatMap(({ name, version, filename, sha256 }) => (name === 'microsoft-edge-stable' && version?.startsWith(major + '.') && filename && sha256 ? [{ version, filename, sha256 }] : []))
		.sort((a, b) => byVersion(a.version, b.version))
		.at(-1);
	if (!newest) throw Error(`packages.microsoft.com has no Edge ${major}`);
	const version = newest.version.replace(/-\d+$/, '');
	const driver = `https://msedgedriver.microsoft.com/${version}/edgedriver_linux64.zip`;
	return {
		version,
		browser: {
			url: `${root}/${newest.filename}`,
			sha256: newest.sha256,
			path: 'opt/microsoft/msedge/msedge'
		},
		driver: { url: driver, sha256: await hashOf(net, driver), path: 'msedgedriver' }
	};
}

export async function pin(browser: OldBrowser, major: number, net: Net = realNet): Promise<Release> {
	switch (sourceFor(browser, major)) {
		case 'chrome-for-testing':
			return chromeForTesting(net, major);
		case 'chromium':
			return chromiumSnapshot(net, major);
		case 'debian':
			return debianChromium(net, major);
		case 'firefox':
			return firefox(net, major);
		case 'image':
			return seleniumEdge(net, major);
		case 'package':
			return edgePackage(net, major);
	}
}

/** Chrome for Testing's chromedriver for a Chromium milestone: Brave, Vivaldi and Opera use it. */
export async function chromedriver(milestone: number, net: Net = realNet): Promise<Chromedriver> {
	const version = await versionForTesting(net, milestone);
	const url = `https://storage.googleapis.com/chrome-for-testing-public/${version}/linux64/chromedriver-linux64.zip`;
	return {
		version,
		driver: { source: 'chromedriver', buildId: version, sha256: await hashOf(net, url) }
	};
}

/** Writes the lockfile, each browser's releases in version order. */
export function write(lock: Lock) {
	for (const key of Object.keys(lock.linux ?? {}) as (keyof Lock[string])[])
		lock.linux![key] = Object.fromEntries(
			Object.entries(lock.linux![key]!).sort(([a], [b]) => Number(a) - Number(b))
		);
	writeFileSync(LOCK_FILE, JSON.stringify(lock, null, '\t') + '\n');
}
