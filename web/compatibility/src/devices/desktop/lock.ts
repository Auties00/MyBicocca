// Pins older releases in releases.lock.json: the newest build of each major version asked for, the
// driver of its time, and the SHA-256 of every archive, read from the publisher where it publishes
// one (Firefox's SHA256SUMS, Microsoft's package index, Docker Hub's digests) and hashed from the
// download where it does not (Chrome for Testing, Chromium snapshots, drivers). The weekly job runs it
// with the versions config/support.ts picks and opens a PR with the result.
//
// Usage: node src/devices/desktop/lock.ts chrome:91 firefox:115 msedge:109 ...
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import {
	geckodriverFor,
	LOCK_FILE,
	readLock,
	sourceFor,
	type Lock,
	type LockBrowser,
	type Release
} from './releases.ts';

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
 * (Google Cloud Storage: Chrome for Testing, Chromium snapshots), the download must match it too.
 */
export async function hashOf(url: string): Promise<string> {
	const response = await fetch(url);
	if (!response.ok || !response.body) throw Error(`${url}: HTTP ${response.status}`);
	const sha256 = createHash('sha256');
	const md5 = createHash('md5');
	for await (const chunk of response.body) {
		sha256.update(chunk);
		md5.update(chunk);
	}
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

export async function pin(browser: LockBrowser, major: number): Promise<Release> {
	switch (sourceFor(browser, major)) {
		case 'chrome-for-testing':
			return chromeForTesting(major);
		case 'chromium':
			return chromiumSnapshot(major);
		case 'firefox':
			return firefox(major);
		case 'image':
			return seleniumEdge(major);
		case 'package':
			return edgePackage(major);
	}
}

/** Chrome for Testing's chromedriver for a Chromium milestone: Brave, Vivaldi and Opera use it. */
export async function chromedriver(milestone: number): Promise<Release> {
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

function write(lock: Lock) {
	for (const key of Object.keys(lock.linux ?? {}) as (keyof Lock[string])[])
		lock.linux![key] = Object.fromEntries(
			Object.entries(lock.linux![key]!).sort(([a], [b]) => Number(a) - Number(b))
		);
	writeFileSync(LOCK_FILE, JSON.stringify(lock, null, '\t') + '\n');
}

if (import.meta.main) {
	// `--matrix`: every old release the matrix asks for that is not pinned yet.
	const { positionals, values } = parseArgs({
		allowPositionals: true,
		options: { matrix: { type: 'boolean' } }
	});
	const lock: Lock = readLock();
	const linux = (lock.linux ??= {});
	const specs = [...positionals];
	if (values.matrix) {
		const { targets } = await import('../../config/matrix.ts');
		for (const t of targets)
			if (t.kind === 'old' && !linux[t.browser as LockBrowser]?.[t.old])
				specs.push(`${t.browser}:${t.old}`);
	}
	for (const spec of specs) {
		const [key, major] = spec.split(':') as [LockBrowser | 'chromedriver', string];
		if (
			!['chrome', 'firefox', 'msedge', 'chromedriver'].includes(key) ||
			!/^\d+$/.test(major ?? '')
		)
			throw Error(`Not browser:major: ${spec}`);
		const release =
			key === 'chromedriver' ? await chromedriver(Number(major)) : await pin(key, Number(major));
		(linux[key] ??= {})[major] = release;
		console.log(`${key} ${major}: ${release.version}`);
		// Written after each, so that a failure keeps what was pinned before it.
		write(lock);
	}
	write(lock);
}
