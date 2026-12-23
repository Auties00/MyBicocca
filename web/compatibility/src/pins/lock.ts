// Pins older desktop releases in releases.lock.json: the newest build of each major version asked
// for, the driver of its time, and the SHA-256 of every archive, read from the publisher where it
// publishes one (Firefox's SHA256SUMS, Microsoft's package index, Docker Hub's digests) and hashed
// from the download where it does not (Chrome for Testing, Chromium snapshots, drivers; Debian's
// packages, checked against the SHA-1 snapshot.debian.org names each by). The weekly
// job runs it (src/cli/lock.ts) with the versions config/support.ts picks and opens a PR with the
// result.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import type { OldBrowser } from '../config/support.ts';
import { geckodriverFor } from '../devices/geckodriver.ts';
import {
	DEBIAN_CHROMIUM,
	DEBIAN_LIBRARY_PATH,
	LOCK_FILE,
	sourceFor,
	type Chromedriver,
	type Lock,
	type Release
} from '../devices/desktop/releases.ts';

async function text(url: string): Promise<string> {
	const response = await fetch(url);
	if (!response.ok) throw Error(`${url}: HTTP ${response.status}`);
	return response.text();
}

async function exists(url: string): Promise<boolean> {
	const response = await fetch(url, { method: 'HEAD' });
	return response.ok;
}

/** The MD5 Google Cloud Storage declares for an object (`x-goog-hash: crc32c=…,md5=…`), base64. */
export function googleMd5(header: string | null): string | undefined {
	return header?.match(/(?:^|,)\s*md5=([^,\s]+)/)?.[1];
}

/**
 * The SHA-256 of what an address serves, hashed as it streams. Where the server declares an MD5
 * (Google Cloud Storage: Chrome for Testing, Chromium snapshots), the download must match it too,
 * and so it must match the SHA-1 given for it (snapshot.debian.org's own name for each file).
 */
export async function hashOf(url: string, sha1?: string): Promise<string> {
	const response = await fetch(url);
	if (!response.ok || !response.body) throw Error(`${url}: HTTP ${response.status}`);
	const sha256 = createHash('sha256');
	const md5 = createHash('md5');
	const sha1sum = createHash('sha1');
	for await (const chunk of response.body) {
		sha256.update(chunk);
		md5.update(chunk);
		sha1sum.update(chunk);
	}
	const sha1Got = sha1sum.digest('hex');
	if (sha1 && sha1 !== sha1Got) throw Error(`${url}: SHA-1 ${sha1Got}, but it is listed as ${sha1}`);
	const declared = googleMd5(response.headers.get('x-goog-hash'));
	const got = md5.digest('base64');
	if (declared && declared !== got)
		throw Error(`${url}: MD5 ${got}, but the server declares ${declared}`);
	return sha256.digest('hex');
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

async function chromeForTesting(major: number): Promise<Release> {
	const all = JSON.parse(
		await text(
			'https://googlechromelabs.github.io/chrome-for-testing/latest-versions-per-milestone.json'
		)
	) as { milestones: Record<string, { version: string }> };
	const version = all.milestones[major]?.version;
	if (!version) throw Error(`Chrome for Testing has no ${major}`);
	const root = `https://storage.googleapis.com/chrome-for-testing-public/${version}/linux64`;
	return {
		version,
		browser: {
			source: 'chrome',
			buildId: version,
			sha256: await hashOf(`${root}/chrome-linux64.zip`)
		},
		driver: {
			source: 'chromedriver',
			buildId: version,
			sha256: await hashOf(`${root}/chromedriver-linux64.zip`)
		}
	};
}

/** Before Chrome for Testing: the first snapshot, from where the release branched, that has both. */
async function chromiumSnapshot(major: number): Promise<Release> {
	const [milestone] = JSON.parse(
		await text(`https://chromiumdash.appspot.com/fetch_milestones?mstone=${major}`)
	) as { chromium_main_branch_position: number; chromium_branch: string }[];
	if (!milestone) throw Error(`chromiumdash knows no milestone ${major}`);
	const root = 'https://storage.googleapis.com/chromium-browser-snapshots/Linux_x64';
	const base = milestone.chromium_main_branch_position;
	for (let position = base; position < base + 80; position++) {
		const browser = `${root}/${position}/chrome-linux.zip`;
		const driver = `${root}/${position}/chromedriver_linux64.zip`;
		if (!(await exists(browser)) || !(await exists(driver))) continue;
		return {
			version: `${major}.0.${milestone.chromium_branch}.0`,
			browser: { source: 'chromium', buildId: String(position), sha256: await hashOf(browser) },
			driver: {
				url: driver,
				sha256: await hashOf(driver),
				path: 'chromedriver_linux64/chromedriver'
			}
		};
	}
	throw Error(`No Chromium snapshot with a chromedriver near ${base} (Chrome ${major})`);
}

const SNAPSHOT = 'https://snapshot.debian.org';

/** An address with the characters Debian's file names carry escaped (`~`, `+`, `:`). */
const escaped = (path: string) => path.replace(/[~+:]/g, (c) => encodeURIComponent(c));

/**
 * A Debian package's amd64 build (or its build for every architecture) on snapshot.debian.org: the
 * address in the archive that first carried it, and its SHA-256, checked against snapshot's SHA-1.
 */
export async function debianPackage(name: string, version: string): Promise<{ url: string; sha256: string }> {
	const { result: versions } = JSON.parse(
		await text(`${SNAPSHOT}/mr/binary/${encodeURIComponent(name)}/`)
	) as { result: { binary_version: string; source: string; version: string }[] };
	const found = versions.find((v) => v.binary_version === version);
	if (!found) throw Error(`snapshot.debian.org has no ${name} ${version}`);
	const files = JSON.parse(
		await text(
			`${SNAPSHOT}/mr/package/${encodeURIComponent(found.source)}/${encodeURIComponent(found.version)}/binfiles/${encodeURIComponent(name)}/${encodeURIComponent(version)}?fileinfo=1`
		)
	) as {
		result: { architecture: string; hash: string }[];
		fileinfo: Record<string, { archive_name: string; first_seen: string; path: string; name: string }[]>;
	};
	const build =
		files.result.find((r) => r.architecture === 'amd64') ??
		files.result.find((r) => r.architecture === 'all');
	const seen = build && files.fileinfo[build.hash]?.toSorted((a, b) => a.first_seen.localeCompare(b.first_seen))[0];
	if (!build || !seen) throw Error(`snapshot.debian.org has no amd64 build of ${name} ${version}`);
	const url = `${SNAPSHOT}/archive/${seen.archive_name}/${seen.first_seen}${escaped(`${seen.path}/${seen.name}`)}`;
	return { url, sha256: await hashOf(url, build.hash) };
}

/** Debian's build of a Chrome release (DEBIAN_CHROMIUM): the browser and its driver, each with its libraries. */
async function debianChromium(major: number): Promise<Release> {
	const release = DEBIAN_CHROMIUM[major];
	if (!release) throw Error(`DEBIAN_CHROMIUM names no Chrome ${major}`);
	const libraries = [];
	for (const spec of release.libraries) {
		const at = spec.indexOf('=');
		libraries.push(await debianPackage(spec.slice(0, at), spec.slice(at + 1)));
	}
	const browser = await debianPackage('chromium', release.version);
	const common = await debianPackage('chromium-common', release.version);
	const driver = await debianPackage('chromium-driver', release.version);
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

async function firefox(major: number): Promise<Release> {
	const root = 'https://archive.mozilla.org/pub/firefox/releases';
	const listing = await text(`${root}/`);
	const releases = [...listing.matchAll(new RegExp(`>(${major}\\.[\\d.]*(?:esr)?)/<`, 'g'))]
		.map((m) => m[1]!)
		.sort(byVersion);
	// The last of that major: of its extended line where there is one.
	const release = releases.filter((r) => r.endsWith('esr')).at(-1) ?? releases.at(-1);
	if (!release) throw Error(`archive.mozilla.org has no Firefox ${major}`);
	const sums = await text(`${root}/${release}/SHA256SUMS`);
	const archive = `linux-x86_64/en-US/firefox-${release}.tar.${major >= 135 ? 'xz' : 'bz2'}`;
	const sha256 = sums
		.split('\n')
		.find((line) => line.endsWith(' ' + archive))
		?.split(' ')[0];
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
		driver: { url: driver, sha256: await hashOf(driver), path: 'geckodriver' }
	};
}

async function seleniumEdge(major: number): Promise<Release> {
	const repository = 'selenium/standalone-edge';
	const { results } = JSON.parse(
		await text(
			`https://hub.docker.com/v2/repositories/${repository}/tags?page_size=100&name=${major}.0`
		)
	) as { results: { name: string; digest: string }[] };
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

async function edgePackage(major: number): Promise<Release> {
	const root = 'https://packages.microsoft.com/repos/edge';
	const index = await text(`${root}/dists/stable/main/binary-amd64/Packages`);
	const packages = index
		.split(/\n\n+/)
		.map((block) =>
			Object.fromEntries(
				block.split('\n').map((line) => [line.split(': ')[0], line.slice(line.indexOf(': ') + 2)])
			)
		)
		.filter((p) => p.Package === 'microsoft-edge-stable' && p.Version?.startsWith(major + '.'))
		.sort((a, b) => byVersion(a.Version!, b.Version!));
	const newest = packages.at(-1);
	if (!newest?.Filename || !newest.SHA256)
		throw Error(`packages.microsoft.com has no Edge ${major}`);
	const version = newest.Version!.replace(/-\d+$/, '');
	const driver = `https://msedgedriver.microsoft.com/${version}/edgedriver_linux64.zip`;
	return {
		version,
		browser: {
			url: `${root}/${newest.Filename}`,
			sha256: newest.SHA256,
			path: 'opt/microsoft/msedge/msedge'
		},
		driver: { url: driver, sha256: await hashOf(driver), path: 'msedgedriver' }
	};
}

export async function pin(browser: OldBrowser, major: number): Promise<Release> {
	switch (sourceFor(browser, major)) {
		case 'chrome-for-testing':
			return chromeForTesting(major);
		case 'chromium':
			return chromiumSnapshot(major);
		case 'debian':
			return debianChromium(major);
		case 'firefox':
			return firefox(major);
		case 'image':
			return seleniumEdge(major);
		case 'package':
			return edgePackage(major);
	}
}

/** Chrome for Testing's chromedriver for a Chromium milestone: Brave, Vivaldi and Opera use it. */
export async function chromedriver(milestone: number): Promise<Chromedriver> {
	const all = JSON.parse(
		await text(
			'https://googlechromelabs.github.io/chrome-for-testing/latest-versions-per-milestone.json'
		)
	) as { milestones: Record<string, { version: string }> };
	const version = all.milestones[milestone]?.version;
	if (!version) throw Error(`Chrome for Testing has no ${milestone}`);
	const url = `https://storage.googleapis.com/chrome-for-testing-public/${version}/linux64/chromedriver-linux64.zip`;
	return {
		version,
		driver: { source: 'chromedriver', buildId: version, sha256: await hashOf(url) }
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
