// The weekly pin job's two commands (.github/workflows/web-compatibility-pins.yml), run from
// web/compatibility:
//
//   node src/cli/pins.ts check
//     Every pinned download still resolves, without downloading it: a HEAD, or a GET of its first
//     byte where HEAD is refused. Where it costs a small file, what is pinned is compared with what
//     the publisher declares: the size (iOS runtimes, Edge packages), the SHA-256 (Firefox's
//     SHA256SUMS, Microsoft's package index, Opera's .sha256sum, Gradle's .sha256, the hash APKMirror
//     shows on the page) or the digest (Docker images, asked of the registry). The hash of a whole
//     download is checked where it is used, by provisioning. Exits 1 listing every broken pin.
//
//   node src/cli/pins.ts refresh [--report <file>] [--durations <file>]
//     Updates what is safe to update unattended, then reports what needs a person:
//     - the StatCounter snapshot (config/statcounter.json), once a newer month is complete, from the
//       CSV behind the page's "Download Data" button, with each browser's stable major at the end
//       of that month (Chromium's schedule, Mozilla's product details, Microsoft's package pool);
//     - desktop releases.lock.json, through lock.ts --matrix: every old release the matrix asks for
//       (after the new snapshot), and the chromedriver of every Chromium milestone Brave, Vivaldi
//       and Opera may be on;
//     - Android and iOS pins are never changed here (APKMirror pages, Firefox tags, an Appium
//       release are chosen by a person): a newer release is reported as "newer available".
//     - with `--durations <file>`, the measured durations main's last web-app.yml run uploaded (the
//       `durations` artifact, which the workflow downloads), written to config/durations.json once
//       checked against the `Durations` schema and only when newer than what is there; no file
//       there (no artifact) is a note.
//     Exits 1 when an update that was due failed; a release that could not be looked up is a note.
import { execFile, spawn } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { Browser, BrowserPlatform, getDownloadUrl } from '@puppeteer/browsers';
import { z } from 'zod';
import { Durations } from '../config/schema.ts';
import { Snapshot } from '../config/support.ts';
import {
	CHROME_STABLE,
	EDGE,
	FIREFOX,
	FIREFOX_CURRENT,
	GECKODRIVER,
	OPERA,
	SAMSUNG,
	SAMSUNG_CURRENT,
	TESTDPC,
	WEBVIEW,
	allPins,
	type Pin
} from '../devices/android/pins.ts';
import { byVersion } from '../devices/desktop/lock.ts';
import {
	isPuppeteer,
	readLock,
	type Artifact,
	type Lock,
	type PuppeteerArtifact,
	type Release
} from '../devices/desktop/releases.ts';
import { PACKAGES, PINS as IOS_PINS } from '../devices/ios/versions.ts';

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export const STATCOUNTER_FILE = file('../config/statcounter.json');
export const DURATIONS_FILE = file('../config/durations.json');
export const GRADLE_WRAPPER = file('../devices/android/apps/gradle/wrapper/gradle-wrapper.properties');
const LOCK_SCRIPT = file('../devices/desktop/lock.ts');

// ---------------------------------------------------------------------------------------------
// Every pin, from the four places that hold them.

/** Something published that confirms a pin, small enough to fetch whole. */
export type Evidence =
	/** A file holding the SHA-256 (and maybe the file name): Opera's `.sha256sum`, Gradle's `.sha256`. */
	| { kind: 'listed-hash'; url: string }
	/** A `SHA256SUMS` list, `<hash>  <name>` per line: Firefox's releases. */
	| { kind: 'sums'; url: string; name: string }
	/** A Debian `Packages` index with each file's SHA256 and Size: Microsoft's Edge repository. */
	| { kind: 'package-index'; url: string; filename: string };

interface Common {
	/** For the report: `desktop linux chrome 128 browser`. */
	id: string;
	/** The file that holds the pin, relative to web/compatibility/src. */
	source: string;
}
export type Pinned =
	| (Common & { kind: 'url'; url: string; sha256?: string; size?: number; evidence?: Evidence })
	/** APKMirror signs a fresh link per visit: the page is what is pinned, with the hash it shows. */
	| (Common & { kind: 'apkmirror'; page: string; sha256: string })
	/** A Docker image by digest, asked of the registry. */
	| (Common & { kind: 'image'; repository: string; digest: string });

const LOCK_SOURCE = 'devices/desktop/releases.lock.json';
const ANDROID_SOURCE = 'devices/android/pins.ts';
const IOS_SOURCE = 'devices/ios/versions.ts';
const GRADLE_SOURCE = 'devices/android/apps/gradle/wrapper/gradle-wrapper.properties';

const PUPPETEER: Record<PuppeteerArtifact['source'], Browser> = {
	chrome: Browser.CHROME,
	chromium: Browser.CHROMIUM,
	chromedriver: Browser.CHROMEDRIVER,
	firefox: Browser.FIREFOX
};
const PLATFORMS: Record<string, BrowserPlatform> = { linux: BrowserPlatform.LINUX };

/** The address an artifact is downloaded from: @puppeteer/browsers' own for those it installs. */
export function artifactUrl(artifact: Artifact, platform: string): string {
	if (!isPuppeteer(artifact)) return artifact.url;
	const target = PLATFORMS[platform];
	if (!target) throw Error(`releases.lock.json names platform ${platform}, which pins.ts cannot resolve`);
	return getDownloadUrl(PUPPETEER[artifact.source], target, artifact.buildId).href;
}

/** What the publisher declares about an address, where it declares it in a small file. */
export function evidenceFor(url: string): Evidence | undefined {
	const firefox = /^(https:\/\/archive\.mozilla\.org\/pub\/firefox\/releases\/[^/]+\/)(.+)$/.exec(url);
	if (firefox) return { kind: 'sums', url: firefox[1] + 'SHA256SUMS', name: firefox[2]! };
	const edge = /^(https:\/\/packages\.microsoft\.com\/repos\/edge\/)(pool\/.+)$/.exec(url);
	if (edge)
		return {
			kind: 'package-index',
			url: edge[1] + 'dists/stable/main/binary-amd64/Packages',
			filename: edge[2]!
		};
	if (/^https:\/\/get\.geo\.opera\.com\/pub\/opera\/android\/.+\.apk$/.test(url))
		return { kind: 'listed-hash', url: url + '.sha256sum' };
	if (/^https:\/\/services\.gradle\.org\/distributions\/.+\.zip$/.test(url))
		return { kind: 'listed-hash', url: url + '.sha256' };
	return undefined;
}

const urlPin = (id: string, source: string, url: string, sha256?: string, size?: number): Pinned => {
	const evidence = evidenceFor(url);
	return {
		kind: 'url',
		id,
		source,
		url,
		...(sha256 ? { sha256: sha256.toLowerCase() } : {}),
		...(size ? { size } : {}),
		...(evidence ? { evidence } : {})
	};
};

/** Every browser, driver and image in the desktop lockfile. */
export function desktopPins(lock: Lock): Pinned[] {
	const out: Pinned[] = [];
	for (const [platform, browsers] of Object.entries(lock))
		for (const [browser, releases] of Object.entries(browsers ?? {}))
			for (const [major, release] of Object.entries(releases ?? {})) {
				const id = `desktop ${platform} ${browser} ${major}`;
				if (release.image) {
					const [repository, digest] = release.image.split('@');
					if (!repository || !digest?.startsWith('sha256:'))
						throw Error(`${id}: image ${release.image} is not name@sha256:…`);
					out.push({ kind: 'image', id: `${id} image`, source: LOCK_SOURCE, repository, digest });
				}
				for (const role of ['browser', 'driver'] as const) {
					const artifact = release[role];
					if (artifact)
						out.push(urlPin(`${id} ${role}`, LOCK_SOURCE, artifactUrl(artifact, platform), artifact.sha256));
				}
			}
	return out;
}

/** Every APK the Android jobs install, and their geckodrivers. */
export function androidPins(
	pins: readonly Pin[],
	geckodrivers: Readonly<Record<string, { url: string; sha256: string }>>
): Pinned[] {
	const out: Pinned[] = pins.map((pin) =>
		pin.source.kind === 'apkmirror'
			? {
					kind: 'apkmirror',
					id: `android ${pin.what}`,
					source: ANDROID_SOURCE,
					page: pin.source.page,
					sha256: pin.sha256.toLowerCase()
				}
			: urlPin(`android ${pin.what}`, ANDROID_SOURCE, pin.source.url, pin.sha256)
	);
	for (const [version, driver] of Object.entries(geckodrivers))
		out.push(urlPin(`android geckodriver ${version}`, ANDROID_SOURCE, driver.url, driver.sha256));
	return out;
}

/** The iOS runtimes downloaded as disk images: their size is pinned, their signature checked on use. */
export function iosPins(packages: Readonly<Record<string, { url: string; size: number }>>): Pinned[] {
	return Object.entries(packages).map(([version, pkg]) =>
		urlPin(`ios runtime ${version}`, IOS_SOURCE, pkg.url, undefined, pkg.size)
	);
}

/** A `.properties` file's values, with its escapes (`https\://`) undone. */
export function parseProperties(text: string): Record<string, string> {
	const out: Record<string, string> = {};
	for (const raw of text.split(/\r?\n/)) {
		const line = raw.trim();
		if (!line || line.startsWith('#') || line.startsWith('!')) continue;
		const at = line.search(/[=:]/);
		if (at < 0) continue;
		out[line.slice(0, at).trim()] = line.slice(at + 1).trim().replace(/\\(.)/g, '$1');
	}
	return out;
}

/** The Gradle distribution the in-app test apps' wrapper downloads, with its pinned SHA-256. */
export function gradlePin(properties: string): Pinned {
	const values = parseProperties(properties);
	const url = values.distributionUrl;
	if (!url) throw Error('gradle-wrapper.properties names no distributionUrl');
	if (!values.distributionSha256Sum) throw Error('gradle-wrapper.properties pins no distributionSha256Sum');
	return urlPin('gradle wrapper distribution', GRADLE_SOURCE, url, values.distributionSha256Sum);
}

export interface Sources {
	lock: Lock;
	android: readonly Pin[];
	geckodrivers: Readonly<Record<string, { url: string; sha256: string }>>;
	ios: Readonly<Record<string, { url: string; size: number }>>;
	gradle: string;
}

export function readSources(): Sources {
	return {
		lock: readLock(),
		android: allPins(),
		geckodrivers: GECKODRIVER,
		ios: PACKAGES,
		gradle: readFileSync(GRADLE_WRAPPER, 'utf8')
	};
}

export function collectPins(sources: Sources = readSources()): Pinned[] {
	return [
		...desktopPins(sources.lock),
		...androidPins(sources.android, sources.geckodrivers),
		...iosPins(sources.ios),
		gradlePin(sources.gradle)
	];
}

// ---------------------------------------------------------------------------------------------
// The network, injected so that the checks can be tested.

export interface Net {
	fetch: typeof fetch;
	/** A page through curl with a browser's user agent: APKMirror answers Node's fetch with 403. */
	page(url: string, referer: string): Promise<string>;
}

const AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

export const realNet: Net = {
	fetch: (input, init) => fetch(input, init),
	async page(url, referer) {
		const { stdout } = await promisify(execFile)(
			'curl',
			['-fsSL', '--retry', '3', '-A', AGENT, '-e', referer, url],
			{ timeout: 2 * 60_000, killSignal: 'SIGKILL', maxBuffer: 32 * 1024 * 1024 }
		).catch((error: Error) => {
			throw Error(`curl ${url}: ${error.message.split('\n')[0]}`, { cause: error });
		});
		return stdout;
	}
};

export interface Options {
	/** Tries per request: a network error, 429 or 5xx is tried again. */
	attempts?: number;
	/** The wait before the second try, doubled for each next one. */
	backoffMs?: number;
	/** Each try's time limit. */
	timeoutMs?: number;
	/** Requests at once (APKMirror pages are fetched one at a time whatever this is). */
	concurrency?: number;
}

const transient = (status: number) => status === 429 || status >= 500;

/** A fetch tried again on transient failures; the last response, or the last error. */
export async function request(net: Net, url: string, init: RequestInit = {}, options: Options = {}): Promise<Response> {
	const { attempts = 3, backoffMs = 2000, timeoutMs = 30_000 } = options;
	for (let attempt = 1; ; attempt++) {
		try {
			const response = await net.fetch(url, { redirect: 'follow', ...init, signal: AbortSignal.timeout(timeoutMs) });
			if (!transient(response.status) || attempt >= attempts) return response;
			await response.body?.cancel();
		} catch (error) {
			if (attempt >= attempts) throw error;
		}
		await new Promise((done) => setTimeout(done, backoffMs * 2 ** (attempt - 1)));
	}
}

/** `bytes 0-0/12345` → 12345. */
export function totalOfRange(header: string | null): number | undefined {
	const total = header?.match(/\/(\d+)\s*$/)?.[1];
	return total ? Number(total) : undefined;
}

/**
 * Whether an address answers, and the size it declares, without downloading it: a HEAD, then a GET
 * of the first byte when HEAD is refused (signed storage links often allow GET only) or names no
 * size. A server that ignores the range is cut off at once.
 */
export async function probe(net: Net, url: string, options: Options = {}): Promise<{ status: number; size?: number }> {
	const head = await request(net, url, { method: 'HEAD' }, options);
	const length = Number(head.headers.get('content-length') ?? NaN);
	if (head.ok && length > 0) return { status: head.status, size: length };
	const ranged = await request(net, url, { headers: { Range: 'bytes=0-0' } }, options);
	await ranged.body?.cancel();
	const size =
		ranged.status === 206
			? totalOfRange(ranged.headers.get('content-range'))
			: ranged.ok
				? Number(ranged.headers.get('content-length') ?? NaN) || undefined
				: undefined;
	if (ranged.ok) return { status: ranged.status, ...(size ? { size } : {}) };
	return { status: head.ok ? head.status : ranged.status };
}

// ---------------------------------------------------------------------------------------------
// check

export interface Result {
	pin: Pinned;
	ok: boolean;
	/** What was confirmed, or what is wrong. */
	detail: string;
}

/** The hash a `.sha256`/`.sha256sum` file holds (alone, or before a file name). */
export function hashInListing(text: string): string | undefined {
	return text.match(/\b[0-9a-f]{64}\b/i)?.[0].toLowerCase();
}

/** The hash a SHA256SUMS list gives a file. */
export function hashInSums(text: string, name: string): string | undefined {
	for (const line of text.split('\n')) {
		const [hash, listed] = line.trim().split(/\s+\*?/);
		if (listed === name && hash) return hash.toLowerCase();
	}
	return undefined;
}

/** A Debian Packages index's SHA256 and Size for a file. */
export function packageEntry(index: string, filename: string): { sha256?: string; size?: number } | undefined {
	for (const block of index.split(/\n\s*\n/)) {
		const fields = new Map(
			block.split('\n').map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()])
		);
		if (fields.get('Filename') !== filename) continue;
		const size = Number(fields.get('Size'));
		return { sha256: fields.get('SHA256')?.toLowerCase(), ...(size > 0 ? { size } : {}) };
	}
	return undefined;
}

class Checker {
	readonly #documents = new Map<string, Promise<string>>();
	readonly #tokens = new Map<string, Promise<string>>();
	readonly net: Net;
	readonly options: Options;

	constructor(net: Net, options: Options) {
		this.net = net;
		this.options = options;
	}

	/** A small published file, fetched once per run however many pins it confirms. */
	document(url: string): Promise<string> {
		let found = this.#documents.get(url);
		if (!found) {
			found = request(this.net, url, {}, this.options).then(async (response) => {
				if (!response.ok) throw Error(`${url}: HTTP ${response.status}`);
				return response.text();
			});
			this.#documents.set(url, found);
		}
		return found;
	}

	async check(pin: Pinned): Promise<Result> {
		try {
			const problem = await this.#problem(pin);
			return problem.ok ? { pin, ok: true, detail: problem.detail } : { pin, ok: false, detail: problem.detail };
		} catch (error) {
			return { pin, ok: false, detail: (error as Error).message };
		}
	}

	async #problem(pin: Pinned): Promise<{ ok: boolean; detail: string }> {
		switch (pin.kind) {
			case 'apkmirror':
				return this.#apkMirror(pin);
			case 'image':
				return this.#image(pin);
			case 'url':
				return this.#url(pin);
		}
	}

	async #url(pin: Extract<Pinned, { kind: 'url' }>): Promise<{ ok: boolean; detail: string }> {
		const { status, size } = await probe(this.net, pin.url, this.options);
		if (status < 200 || status >= 300) return { ok: false, detail: `HTTP ${status}` };
		const confirmed = [`HTTP ${status}`];
		let expectedSize = pin.size;
		if (pin.evidence) {
			const declared = await this.#declared(pin.evidence);
			if (!declared.sha256)
				return { ok: false, detail: `${pin.evidence.url} lists no hash for it` };
			if (pin.sha256 && declared.sha256 !== pin.sha256)
				return { ok: false, detail: `${pin.evidence.url} lists SHA-256 ${declared.sha256}, pinned ${pin.sha256}` };
			confirmed.push('SHA-256 as published');
			expectedSize ??= declared.size;
		}
		if (expectedSize) {
			if (size === undefined) return { ok: false, detail: `declares no size; ${expectedSize} bytes expected` };
			if (size !== expectedSize) return { ok: false, detail: `serves ${size} bytes, ${expectedSize} expected` };
			confirmed.push(`${size} bytes`);
		}
		return { ok: true, detail: confirmed.join(', ') };
	}

	async #declared(evidence: Evidence): Promise<{ sha256?: string; size?: number }> {
		const text = await this.document(evidence.url);
		switch (evidence.kind) {
			case 'listed-hash':
				return { sha256: hashInListing(text) };
			case 'sums': {
				const sha256 = hashInSums(text, evidence.name);
				if (!sha256) throw Error(`${evidence.url} lists no ${evidence.name}`);
				return { sha256 };
			}
			case 'package-index': {
				const entry = packageEntry(text, evidence.filename);
				if (!entry) throw Error(`${evidence.url} no longer lists ${evidence.filename}`);
				return entry;
			}
		}
	}

	async #apkMirror(pin: Extract<Pinned, { kind: 'apkmirror' }>): Promise<{ ok: boolean; detail: string }> {
		const html = await this.net.page(pin.page, 'https://www.apkmirror.com/');
		if (!html.toLowerCase().includes(pin.sha256))
			return { ok: false, detail: `the page no longer shows SHA-256 ${pin.sha256}` };
		if (!/download\/\?key=[0-9a-f]+/.test(html)) return { ok: false, detail: 'the page has no download link' };
		return { ok: true, detail: 'page shows the pinned SHA-256 and a download link' };
	}

	/** An anonymous pull token for a Docker Hub repository. */
	#token(repository: string): Promise<string> {
		let found = this.#tokens.get(repository);
		if (!found) {
			const url = `https://auth.docker.io/token?service=registry.docker.io&scope=repository:${repository}:pull`;
			found = request(this.net, url, {}, this.options).then(async (response) => {
				if (!response.ok) throw Error(`${url}: HTTP ${response.status}`);
				const { token } = (await response.json()) as { token?: string };
				if (!token) throw Error(`${url}: no token`);
				return token;
			});
			this.#tokens.set(repository, found);
		}
		return found;
	}

	/** The registry's answer for the manifest by digest: a HEAD, which Docker Hub does not count. */
	async #image(pin: Extract<Pinned, { kind: 'image' }>): Promise<{ ok: boolean; detail: string }> {
		const token = await this.#token(pin.repository);
		const response = await request(
			this.net,
			`https://registry-1.docker.io/v2/${pin.repository}/manifests/${pin.digest}`,
			{
				method: 'HEAD',
				headers: {
					Authorization: `Bearer ${token}`,
					Accept: [
						'application/vnd.oci.image.index.v1+json',
						'application/vnd.docker.distribution.manifest.list.v2+json',
						'application/vnd.docker.distribution.manifest.v2+json',
						'application/vnd.oci.image.manifest.v1+json'
					].join(', ')
				}
			},
			this.options
		);
		if (!response.ok) return { ok: false, detail: `registry answers HTTP ${response.status}` };
		const digest = response.headers.get('docker-content-digest');
		if (digest && digest !== pin.digest) return { ok: false, detail: `registry serves ${digest}` };
		return { ok: true, detail: 'digest served by the registry' };
	}
}

/** Runs each item through `work`, `limit` at a time, keeping the order. */
async function pool<T, R>(items: readonly T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
	const out: R[] = new Array(items.length);
	let next = 0;
	const worker = async () => {
		while (next < items.length) {
			const index = next++;
			out[index] = await work(items[index]!);
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
	return out;
}

/** Checks every pin; APKMirror's pages one at a time, beside the rest, to stay clear of its bot wall. */
export async function checkPins(pins: readonly Pinned[], net: Net = realNet, options: Options = {}): Promise<Result[]> {
	const checker = new Checker(net, options);
	const apk = pins.filter((p) => p.kind === 'apkmirror');
	const rest = pins.filter((p) => p.kind !== 'apkmirror');
	const [a, b] = await Promise.all([
		pool(apk, 1, (p) => checker.check(p)),
		pool(rest, options.concurrency ?? 8, (p) => checker.check(p))
	]);
	const byPin = new Map([...a, ...b].map((r) => [r.pin, r]));
	return pins.map((p) => byPin.get(p)!);
}

export const where = (pin: Pinned) =>
	pin.kind === 'url' ? pin.url : pin.kind === 'apkmirror' ? pin.page : `${pin.repository}@${pin.digest}`;

/** The check's report: every broken pin first, then a line for each one that is fine. */
export function formatResults(results: readonly Result[]): string {
	const broken = results.filter((r) => !r.ok);
	const lines = [
		`Checked ${results.length} pinned downloads: ${results.length - broken.length} fine, ${broken.length} broken.`
	];
	if (broken.length) {
		lines.push('', 'Broken:');
		for (const r of broken) lines.push(`- ${r.pin.id} (${r.pin.source}): ${where(r.pin)}: ${r.detail}`);
	}
	lines.push('', 'Fine:');
	for (const r of results.filter((r) => r.ok)) lines.push(`- ${r.pin.id}: ${r.detail}`);
	return lines.join('\n');
}

// ---------------------------------------------------------------------------------------------
// refresh: the StatCounter snapshot

/** The newest complete month before `now`: `2026-11` in December 2026. */
export function previousMonth(now: Date): string {
	const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
	return date.toISOString().slice(0, 7);
}

/** The first instant after a month, UTC. */
export function monthEnd(month: string): number {
	const [year, m] = month.split('-').map(Number) as [number, number];
	return Date.UTC(year, m, 1);
}

/**
 * The CSV the page's "Download Data" button serves (desktop browser versions in Italy, one month):
 * public, licensed CC BY-SA, and what the checked-in snapshot was taken from.
 */
export function statcounterCsvUrl(month: string): string {
	const compact = month.replace('-', '');
	const params = new URLSearchParams({
		device: 'Desktop',
		device_hidden: 'desktop',
		statType_hidden: 'browser_version',
		region_hidden: 'IT',
		granularity: 'monthly',
		statType: 'Browser Version',
		region: 'Italy',
		fromInt: compact,
		toInt: compact,
		fromMonthYear: month,
		toMonthYear: month,
		csv: '1'
	});
	return `https://gs.statcounter.com/chart.php?${params}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * The shares in StatCounter's CSV, in its order, refused unless it is the month asked for, adds up
 * to about 100% and names Chrome, Firefox and Edge releases: anything else is not the download the
 * snapshot is made from, and the snapshot is left as it is.
 */
export function parseStatcounterCsv(csv: string, month: string): Record<string, number> {
	const [header, ...rows] = csv.trim().split(/\r?\n/);
	const [year, m] = month.split('-').map(Number) as [number, number];
	const expected = `"Browser Version","Market Share Perc. (${MONTHS[m - 1]} ${year})"`;
	if (header?.trim() !== expected) throw Error(`StatCounter's CSV starts ${JSON.stringify(header)}, not ${expected}`);
	const share: Record<string, number> = {};
	for (const row of rows) {
		const match = /^"((?:[^"]|"")*)",(\d+(?:\.\d+)?)$/.exec(row.trim());
		if (!match) throw Error(`StatCounter's CSV has a row that is not "label",share: ${row}`);
		share[match[1]!.replace(/""/g, '"')] = Number(match[2]);
	}
	const total = Object.values(share).reduce((a, b) => a + b, 0);
	if (Math.abs(total - 100) > 1.5) throw Error(`StatCounter's shares add up to ${total.toFixed(2)}%, not 100%`);
	for (const label of ['Chrome', 'Firefox', 'Edge'])
		if (!Object.keys(share).some((k) => new RegExp(`^${label} \\d+`).test(k)))
			throw Error(`StatCounter's CSV names no ${label} release`);
	return share;
}

/** The newest major released before `end` (ms), from each major's first release time. */
export function latestReleasedBy(released: ReadonlyMap<number, number>, end: number): number | undefined {
	let best: number | undefined;
	for (const [major, at] of released) if (at < end && (best === undefined || major > best)) best = major;
	return best;
}

/** Mozilla's product details (`{"161.0": "2026-11-24"}`): each Firefox major's release day. */
export function firefoxReleased(history: Record<string, string>): Map<number, number> {
	const out = new Map<number, number>();
	for (const [version, day] of Object.entries(history)) {
		const major = Number.parseInt(version, 10);
		const at = Date.parse(day + 'T00:00:00Z');
		if (major && !Number.isNaN(at)) out.set(major, Math.min(at, out.get(major) ?? Infinity));
	}
	return out;
}

/** Microsoft's package pool listing: when each Edge major's first Linux package appeared. */
export function edgeFirstSeen(listing: string): Map<number, number> {
	const out = new Map<number, number>();
	const pattern = /microsoft-edge-stable_(\d+)\.[\d.]+-\d+_amd64\.deb<\/a>\s+(\d{2})-(\w{3})-(\d{4}) (\d{2}):(\d{2})/g;
	for (const [, major, day, mon, year, hour, minute] of listing.matchAll(pattern)) {
		const month = MONTHS.indexOf(mon!);
		if (month < 0) continue;
		const at = Date.UTC(Number(year), month, Number(day), Number(hour), Number(minute));
		out.set(Number(major), Math.min(at, out.get(Number(major)) ?? Infinity));
	}
	return out;
}

async function json<T>(net: Net, url: string, init: RequestInit = {}): Promise<T> {
	const response = await request(net, url, init);
	if (!response.ok) throw Error(`${url}: HTTP ${response.status}`);
	return (await response.json()) as T;
}

async function text(net: Net, url: string): Promise<string> {
	const response = await request(net, url);
	if (!response.ok) throw Error(`${url}: HTTP ${response.status}`);
	return response.text();
}

/** Chrome for Testing's current channels: `{ Stable: 159, Beta: 161 }`. */
async function chromeChannels(net: Net): Promise<{ stable: number; beta: number }> {
	const { channels } = await json<{ channels: Record<string, { version: string }> }>(
		net,
		'https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions.json'
	);
	const major = (channel: string) => {
		const found = Number.parseInt(channels[channel]?.version ?? '', 10);
		if (!found) throw Error(`Chrome for Testing names no ${channel} version`);
		return found;
	};
	return { stable: major('Stable'), beta: major('Beta') };
}

/**
 * Chrome's stable major at the end of a month: Chromium's schedule gives each milestone's stable
 * day (the early-stable rollout a week before is not counted, as StatCounter's month shows).
 */
async function chromeStableAt(net: Net, end: number): Promise<number> {
	const { stable } = await chromeChannels(net);
	for (let milestone = stable; milestone > stable - 12; milestone--) {
		const { mstones } = await json<{ mstones: { stable_date?: string }[] }>(
			net,
			`https://chromiumdash.appspot.com/fetch_milestone_schedule?mstone=${milestone}`
		);
		const day = mstones[0]?.stable_date;
		if (day && Date.parse(day.replace(/Z?$/, 'Z')) < end) return milestone;
	}
	throw Error('Chromium\'s schedule names no stable milestone before the month ended');
}

async function stableAt(net: Net, month: string): Promise<Snapshot['stable']> {
	const end = monthEnd(month);
	const [chrome, firefox, msedge] = await Promise.all([
		chromeStableAt(net, end),
		json<Record<string, string>>(net, 'https://product-details.mozilla.org/1.0/firefox_history_major_releases.json').then(
			(history) => latestReleasedBy(firefoxReleased(history), end)
		),
		text(net, 'https://packages.microsoft.com/repos/edge/pool/main/m/microsoft-edge-stable/').then((listing) =>
			latestReleasedBy(edgeFirstSeen(listing), end)
		)
	]);
	if (!firefox) throw Error(`Mozilla's product details name no Firefox released before the end of ${month}`);
	if (!msedge) throw Error(`Microsoft's package pool has no Edge released before the end of ${month}`);
	return { chrome, firefox, msedge };
}

/**
 * The snapshot of a newer month, or undefined when the checked-in one is already the newest complete
 * month. Keeps the file's comment and provenance; the new snapshot is checked by support.ts' schema.
 */
export async function newerSnapshot(current: Snapshot, now: Date, net: Net): Promise<Snapshot | undefined> {
	const month = previousMonth(now);
	if (current.month >= month) return undefined;
	const response = await request(net, statcounterCsvUrl(month));
	if (!response.ok) throw Error(`StatCounter's CSV for ${month}: HTTP ${response.status}`);
	const share = parseStatcounterCsv(await response.text(), month);
	const stable = await stableAt(net, month);
	return Snapshot.parse({
		...(current.$comment ? { $comment: current.$comment } : {}),
		source: current.source,
		region: current.region,
		platform: current.platform,
		month,
		fetched: now.toISOString().slice(0, 10),
		stable,
		share
	});
}

// ---------------------------------------------------------------------------------------------
// refresh: the desktop lockfile

/**
 * How far behind Chrome's stable milestone Brave, Vivaldi and Opera may be: Brave follows Chrome's
 * stable within days, Vivaldi stays up to two milestones behind (it follows Chromium's extended
 * stable), Opera up to three. Six leaves room, and matches the window the lockfile was started with.
 */
export const CHROMEDRIVER_BEHIND = 6;

/**
 * The Chromium milestones whose chromedriver must be pinned for Brave, Vivaldi and Opera, whichever
 * release their repositories serve this week: from CHROMEDRIVER_BEHIND below Chrome's stable to its
 * Beta, plus any milestone seen in a browser's own release (Brave's), each only where Chrome for
 * Testing publishes a driver. The engine is read from the installed browser only at run time, and
 * none of the three publishes it in its package index: a window is what can be known in advance.
 */
export function chromedriverMilestones(
	channels: { stable: number; beta: number },
	published: ReadonlySet<number>,
	seen: readonly number[] = []
): number[] {
	const wanted = new Set(seen);
	for (let m = channels.stable - CHROMEDRIVER_BEHIND; m <= channels.beta; m++) wanted.add(m);
	return [...wanted].filter((m) => published.has(m)).sort((a, b) => a - b);
}

/** What lock.ts added: `chrome 133: 133.0.6943.141`, per platform when there are several. */
export function lockAdditions(before: Lock, after: Lock): string[] {
	const out: string[] = [];
	const platforms = Object.keys(after);
	for (const platform of platforms)
		for (const [browser, releases] of Object.entries(after[platform] ?? {}))
			for (const [major, release] of Object.entries(releases ?? {})) {
				const old = (before[platform] as Record<string, Record<string, Release> | undefined> | undefined)?.[browser]?.[major];
				if (JSON.stringify(old) === JSON.stringify(release)) continue;
				const name = `${platforms.length > 1 ? platform + ' ' : ''}${browser} ${major}`;
				out.push(old ? `${name}: re-pinned as ${release.version}` : `${name}: ${release.version}`);
			}
	return out;
}

/** Brave's Chromium milestone, from its newest release's name (`Release v1.101.67 (Chromium 159.0…)`). */
async function braveMilestone(net: Net): Promise<number> {
	const release = await json<{ name?: string }>(net, 'https://api.github.com/repos/brave/brave-browser/releases/latest', {
		headers: githubHeaders()
	});
	const milestone = release.name?.match(/Chromium (\d+)\./)?.[1];
	if (!milestone) throw Error(`Brave's newest release names no Chromium: ${release.name}`);
	return Number(milestone);
}

function runLock(specs: readonly string[]): Promise<void> {
	return new Promise((done, fail) => {
		const child = spawn(process.execPath, [LOCK_SCRIPT, '--matrix', ...specs], { stdio: 'inherit' });
		child.on('error', fail);
		child.on('exit', (code, signal) =>
			code === 0 ? done() : fail(Error(`lock.ts --matrix ${specs.join(' ')} ended with ${signal ?? `exit code ${code}`}`))
		);
	});
}

// ---------------------------------------------------------------------------------------------
// refresh: newer releases a person decides on

function githubHeaders(): Record<string, string> {
	const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;
	return {
		Accept: 'application/vnd.github+json',
		'User-Agent': 'mybicocca-compatibility-pins',
		...(token ? { Authorization: `Bearer ${token}` } : {})
	};
}

const githubLatest = (net: Net, repository: string) =>
	json<{ tag_name: string }>(net, `https://api.github.com/repos/${repository}/releases/latest`, {
		headers: githubHeaders()
	}).then((r) => r.tag_name);

/** The newest stable release an APKMirror app page lists, from its release links. */
export function latestOnApkMirror(listing: string, app: string): string | undefined {
	const escaped = app.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const releases = [...listing.matchAll(new RegExp(`href="/apk/${escaped}/([a-z0-9-]+)-release/"`, 'g'))]
		.map((m) => m[1]!)
		.filter((slug) => !/(?:^|-)(?:beta|alpha|canary|dev)(?:-|$)/.test(slug))
		.map((slug) => slug.match(/(\d+(?:-\d+)+)$/)?.[1]?.replace(/-/g, '.'))
		.filter((v): v is string => !!v)
		.sort(byVersion);
	return releases.at(-1);
}

/** `<org>/<app>` of an APKMirror release page. */
export function apkMirrorApp(page: string): string {
	const app = new URL(page).pathname.match(/^\/apk\/([^/]+\/[^/]+)\//)?.[1];
	if (!app) throw Error(`Not an APKMirror page: ${page}`);
	return app;
}

async function apkMirrorLatest(net: Net, pin: Pin): Promise<string> {
	if (pin.source.kind !== 'apkmirror') throw Error(`${pin.what} is not from APKMirror`);
	const app = apkMirrorApp(pin.source.page);
	const latest = latestOnApkMirror(await net.page(`https://www.apkmirror.com/apk/${app}/`, 'https://www.apkmirror.com/'), app);
	if (!latest) throw Error(`APKMirror lists no release of ${app}`);
	return latest;
}

/** Opera's build folder (`10500`) in an APK address. */
export const operaFolder = (url: string) => url.match(/\/android\/(\d+)\//)?.[1] ?? '';

export interface Watched {
	what: string;
	pinned: string;
	where: string;
	latest: (net: Net) => Promise<string>;
}

/** The pins a person updates, and where each one's newest release is read. */
export function watched(): Watched[] {
	const chromeAndroid = (net: Net) =>
		json<{ version: string }[]>(net, 'https://chromiumdash.appspot.com/fetch_releases?channel=Stable&platform=Android&num=1').then(
			([release]) => {
				if (!release) throw Error('chromiumdash names no stable Chrome for Android');
				return release.version;
			}
		);
	const webview = Object.values(WEBVIEW)
		.map((p) => p.version)
		.sort(byVersion)
		.at(-1)!;
	const firefoxAndroid = FIREFOX[FIREFOX_CURRENT]!;
	const samsung = SAMSUNG[SAMSUNG_CURRENT]!;
	const gradle = parseProperties(readFileSync(GRADLE_WRAPPER, 'utf8')).distributionUrl ?? '';
	const npmLatest = (name: string) => (net: Net) =>
		json<{ version: string }>(net, `https://registry.npmjs.org/${name}/latest`).then((r) => r.version);
	return [
		{ what: 'Chrome for Android', pinned: CHROME_STABLE.version, where: ANDROID_SOURCE, latest: chromeAndroid },
		{ what: 'Android System WebView', pinned: webview, where: ANDROID_SOURCE, latest: chromeAndroid },
		{
			what: 'Firefox for Android',
			pinned: firefoxAndroid.version,
			where: ANDROID_SOURCE,
			latest: (net) =>
				json<{ version: string }>(net, 'https://product-details.mozilla.org/1.0/mobile_versions.json').then((r) => r.version)
		},
		{ what: 'Samsung Internet', pinned: samsung.version, where: ANDROID_SOURCE, latest: (net) => apkMirrorLatest(net, samsung) },
		{ what: 'Edge for Android', pinned: EDGE.version, where: ANDROID_SOURCE, latest: (net) => apkMirrorLatest(net, EDGE) },
		{
			what: "Opera for Android (build folder on Opera's server)",
			pinned: operaFolder(OPERA.source.kind === 'direct' ? OPERA.source.url : ''),
			where: ANDROID_SOURCE,
			latest: async (net) => {
				const listing = await text(net, 'https://get.geo.opera.com/pub/opera/android/');
				const folders = [...listing.matchAll(/href="(\d+)\/"/g)].map((m) => m[1]!).sort(byVersion);
				if (!folders.length) throw Error("Opera's server lists no build folder");
				return folders.at(-1)!;
			}
		},
		{ what: 'TestDPC', pinned: TESTDPC.version, where: ANDROID_SOURCE, latest: (net) => githubLatest(net, 'googlesamples/android-testdpc') },
		{
			what: 'geckodriver',
			pinned: Object.keys(GECKODRIVER).sort(byVersion).at(-1)!,
			where: `${ANDROID_SOURCE}, devices/desktop/releases.ts`,
			latest: (net) => githubLatest(net, 'mozilla/geckodriver')
		},
		{ what: 'Firefox for iOS (tag)', pinned: IOS_PINS.firefox, where: IOS_SOURCE, latest: (net) => githubLatest(net, 'mozilla-mobile/firefox-ios') },
		{ what: 'Appium', pinned: IOS_PINS.appium, where: IOS_SOURCE, latest: npmLatest('appium') },
		{ what: 'Appium XCUITest driver', pinned: IOS_PINS.xcuitest, where: IOS_SOURCE, latest: npmLatest('appium-xcuitest-driver') },
		{
			what: 'Gradle (in-app test apps)',
			pinned: gradle.match(/gradle-([\d.]+)-/)?.[1] ?? gradle,
			where: GRADLE_SOURCE,
			latest: (net) => json<{ version: string }>(net, 'https://services.gradle.org/versions/current').then((r) => r.version)
		}
	];
}

// ---------------------------------------------------------------------------------------------
// refresh: the measured durations

/**
 * The new content of durations.json from the one main's run uploaded: checked by the schema (a
 * malformed artifact throws), and kept only when measured later than the file it would replace.
 */
export function durationsUpdate(downloaded: string, current: string | undefined): { content?: string; line: string } {
	const parsed = Durations.safeParse(JSON.parse(downloaded));
	if (!parsed.success) throw Error(`the durations artifact does not match the Durations schema: ${z.prettifyError(parsed.error)}`);
	const next = parsed.data;
	const from = next.run ? ` (${next.run})` : '';
	if (current !== undefined) {
		const previous = Durations.parse(JSON.parse(current));
		if (Date.parse(previous.measured) >= Date.parse(next.measured))
			return { line: `durations.json: measured ${previous.measured}, nothing newer on main${from}` };
	}
	return {
		content: JSON.stringify(next, null, '\t') + '\n',
		line: `durations.json: ${Object.keys(next.minutes).length} targets measured ${next.measured}${from}`
	};
}

// ---------------------------------------------------------------------------------------------
// refresh

export interface RefreshReport {
	updated: string[];
	newer: string[];
	current: string[];
	notes: string[];
	failed: string[];
}

export async function refresh(
	net: Net = realNet,
	now = new Date(),
	options: { durations?: string } = {}
): Promise<RefreshReport> {
	const report: RefreshReport = { updated: [], newer: [], current: [], notes: [], failed: [] };

	if (!options.durations) report.notes.push('durations.json left as it is: no --durations file given');
	else if (!existsSync(options.durations))
		report.notes.push(`durations.json left as it is: main's recent runs left no durations artifact (${options.durations})`);
	else
		try {
			const current = existsSync(DURATIONS_FILE) ? readFileSync(DURATIONS_FILE, 'utf8') : undefined;
			const update = durationsUpdate(readFileSync(options.durations, 'utf8'), current);
			if (update.content) {
				writeFileSync(DURATIONS_FILE, update.content);
				report.updated.push(update.line);
			} else report.current.push(update.line);
		} catch (error) {
			report.failed.push(`durations.json left as it is: ${(error as Error).message}`);
		}

	// The snapshot first: lock.ts --matrix pins the old releases the new snapshot asks for.
	try {
		const current = Snapshot.parse(JSON.parse(readFileSync(STATCOUNTER_FILE, 'utf8')));
		const next = await newerSnapshot(current, now, net);
		if (next) {
			writeFileSync(STATCOUNTER_FILE, JSON.stringify(next, null, '\t') + '\n');
			const stable = Object.entries(next.stable).map(([b, v]) => `${b} ${v}`).join(', ');
			report.updated.push(`StatCounter snapshot: ${current.month} to ${next.month} (stable at its end: ${stable})`);
		} else report.current.push(`StatCounter snapshot: ${current.month} is the newest complete month`);
	} catch (error) {
		report.failed.push(`StatCounter snapshot left as it is: ${(error as Error).message}`);
	}

	try {
		const before = readLock();
		const channels = await chromeChannels(net);
		const { milestones } = await json<{ milestones: Record<string, unknown> }>(
			net,
			'https://googlechromelabs.github.io/chrome-for-testing/latest-versions-per-milestone.json'
		);
		const seen: number[] = [];
		try {
			seen.push(await braveMilestone(net));
		} catch (error) {
			report.notes.push(`Brave's Chromium not read (the milestone window still covers it): ${(error as Error).message}`);
		}
		const wanted = chromedriverMilestones(channels, new Set(Object.keys(milestones).map(Number)), seen);
		const missing = wanted.filter((m) => !before.linux?.chromedriver?.[String(m)]);
		try {
			await runLock(missing.map((m) => `chromedriver:${m}`));
		} finally {
			// lock.ts writes after each pin: what it pinned before a failure is kept and reported.
			const added = lockAdditions(before, readLock());
			for (const line of added) report.updated.push(`releases.lock.json: ${line}`);
			if (!added.length)
				report.current.push(`releases.lock.json: every old release the matrix asks for, and chromedriver ${wanted[0]}–${wanted.at(-1)}`);
		}
	} catch (error) {
		report.failed.push(`releases.lock.json: ${(error as Error).message}`);
	}

	for (const item of watched()) {
		try {
			const latest = await item.latest(net);
			if (byVersion(latest, item.pinned) > 0)
				report.newer.push(`${item.what}: ${latest} (pinned ${item.pinned}, in ${item.where})`);
			else report.current.push(`${item.what}: ${item.pinned}`);
		} catch (error) {
			report.notes.push(`${item.what}: newest release not read: ${(error as Error).message}`);
		}
	}
	return report;
}

export function formatRefresh(report: RefreshReport): string {
	const section = (title: string, lines: string[]) => (lines.length ? [`### ${title}`, ...lines.map((l) => `- ${l}`), ''] : []);
	return [
		'## Pins refreshed',
		'',
		...section('Failed', report.failed),
		...section('Updated', report.updated),
		...section('Newer available (a person updates these)', report.newer),
		...section('Could not look up', report.notes),
		...section('Up to date', report.current)
	].join('\n');
}

function summary(markdown: string) {
	if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown + '\n');
}

if (import.meta.main) {
	const { positionals, values } = parseArgs({
		allowPositionals: true,
		options: { report: { type: 'string' }, durations: { type: 'string' } }
	});
	const [command] = positionals;
	if (command === 'check') {
		const results = await checkPins(collectPins());
		const text = formatResults(results);
		console.log(text);
		summary(`## Pinned downloads\n\n${text}`);
		if (values.report) writeFileSync(values.report, text + '\n');
		process.exitCode = results.some((r) => !r.ok) ? 1 : 0;
	} else if (command === 'refresh') {
		const report = await refresh(realNet, new Date(), values.durations ? { durations: values.durations } : {});
		const text = formatRefresh(report);
		console.log(text);
		summary(text);
		if (values.report) writeFileSync(values.report, text + '\n');
		process.exitCode = report.failed.length ? 1 : 0;
	} else {
		console.error('Usage: node src/cli/pins.ts check | refresh [--report <file>] [--durations <file>]');
		process.exitCode = 2;
	}
}
