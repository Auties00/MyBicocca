// Pinned files for the Android jobs, downloaded once into the cache by hash (src/download.ts), and
// APKMirror's signed links followed to the file.
//
// In CI each pinned APK is also cached across jobs under its own SHA-256 (.github/actions/android-host):
// emulator.ts hands the target to the later steps (MYBICOCCA_TARGET), and before the emulator boots
//   node src/devices/android/download.ts plan    →   $GITHUB_OUTPUT: key1/path1… for actions/cache
//   node src/devices/android/download.ts fetch   →   the files the cache did not have, downloaded
// so APKMirror is asked once per pin, not once per job. A Google Play pin's files (its base APK and
// splits) are kept together, in one folder and one cache entry.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { appendFile, mkdtemp, open, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { Env } from '../../config/env.ts';
import { AGENT, HttpError, backoffMs, downloadPinned, fetchTo, isBusy, retryAfterMs } from '../../download.ts';
import { messageOf } from '../../errors.ts';
import { downloadToFile } from '../../pins/play/http.ts';
import { Play } from '../../pins/play/release.ts';
import type { AndroidTarget } from './browsers.ts';
import { parseTarget } from './emulator.ts';
import { pinsFor, type Pin, type Source } from './pins.ts';

/** Where a pin is kept in the cache: the name carries the hash, so a pin that changes never meets an old file. */
export function pinPath(pin: { sha256: string; file: string }, cache: string): string {
	return join(cache, 'pins', `${pin.sha256.slice(0, 16)}-${pin.file}`);
}

/** Where the mirror keeps a pinned APK: by its hash, so a file there is the pin or nothing. */
export const mirrorKey = (sha256: string) => `android-apks/${sha256.toLowerCase()}.apk`;

/** The mirror's public address of a pinned APK. */
export const mirrorUrl = (mirror: string, sha256: string) => `${mirror.replace(/\/+$/, '')}/${mirrorKey(sha256)}`;

/** The cache key of a pin: its SHA-256, or for a Play pin one over its files' in order. */
export function pinKey(pin: Pick<Pin, 'sha256' | 'files'>): string {
	if (!pin.files) return pin.sha256;
	return createHash('sha256')
		.update(pin.files.map((f) => `${f.name} ${f.sha256}`).join('\n'))
		.digest('hex');
}

/** Where a pin is cached: its file, or the folder of a Play pin's files (named after its base APK). */
export function cachePath(pin: Pick<Pin, 'sha256' | 'file' | 'files'>, cache: string): string {
	if (!pin.files) return pinPath(pin, cache);
	return join(cache, 'pins', `${pinKey(pin).slice(0, 16)}-${pin.file.replace(/-base\.apk$|\.apk$/, '')}`);
}

/** The mirror's address (MYBICOCCA_APK_MIRROR), when the environment names one. */
const MIRROR = () => Env.pick({ MYBICOCCA_APK_MIRROR: true }).parse(process.env).MYBICOCCA_APK_MIRROR;

/**
 * The pinned file on disk, downloaded into `cache` if it is not there yet. An APKMirror pin is asked
 * of the mirror first (`mirror`, MYBICOCCA_APK_MIRROR): APKMirror answers GitHub's runners with a
 * Cloudflare challenge. A file the mirror lacks (404) is asked of APKMirror; either way the pinned
 * hash decides.
 */
export function fetchPinned(
	pin: { sha256: string; source: Source; file: string },
	cache: string,
	log: (line: string) => void = console.log,
	mirror: string | undefined = MIRROR()
): Promise<string> {
	const { source } = pin;
	if (source.kind === 'play') throw Error(`${pin.file} is a Google Play pin: fetchPin downloads its files`);
	const fromApkMirror = async (to: string) => {
		if (source.kind !== 'apkmirror') throw Error('not an APKMirror pin');
		if (mirror) {
			const url = mirrorUrl(mirror, pin.sha256);
			try {
				return await fetchTo(url, to);
			} catch (error) {
				if (!(error instanceof HttpError && error.status === 404)) throw error;
				log(`${pin.file} is not on the mirror (${url}): asking APKMirror`);
			}
		}
		await apkMirror(source.page, to, log);
	};
	return downloadPinned(source.kind === 'direct' ? source.url : fromApkMirror, pin.sha256, pinPath(pin, cache), { log });
}

/**
 * Every file of a pin on disk, in install order (a Play pin's base APK, then its splits), each
 * downloaded into `cache` unless it is there. A Play pin's files are asked of the mirror (`mirror`,
 * MYBICOCCA_APK_MIRROR), where `node src/cli/mirror.ts update` stored them: Google Play's token
 * dispenser refuses GitHub's runners. A file the mirror lacks (404), or every file when there is no
 * mirror (a run on a person's machine), is asked of Google Play by the pinned versionCode; either
 * way each file's pinned hash decides.
 */
export async function fetchPin(
	pin: Pin,
	cache: string,
	log: (line: string) => void = console.log,
	mirror: string | undefined = MIRROR(),
	play: () => Play = () => new Play(log)
): Promise<string[]> {
	const { source, files } = pin;
	if (source.kind !== 'play' || !files) return [await fetchPinned(pin, cache, log, mirror)];
	let delivery: ReturnType<Play['delivery']> | undefined;
	const fromPlay = async (name: string, to: string) => {
		delivery ??= play().delivery(source.package, source.profile, source.versionCode);
		try {
			const { delivery: found, headers } = await delivery;
			const url = name === 'base' ? found.base.url : found.splits.find((s) => s.name === name)?.url;
			if (!url) throw Error(`Google Play's delivery of ${pin.what} has no ${name}`);
			await downloadToFile(url, to, headers);
		} catch (error) {
			// A signed address may have expired, or the answer may have been refused: asked again on the next try.
			delivery = undefined;
			throw Error(
				`${pin.what}: ${name} from Google Play: ${messageOf(error)} (GitHub's runners are refused; \`node src/cli/mirror.ts update\` stores a pin on the mirror)`,
				{ cause: error }
			);
		}
	};
	const dir = cachePath(pin, cache);
	const paths: string[] = [];
	for (const file of files) {
		const get = async (to: string) => {
			if (mirror) {
				const url = mirrorUrl(mirror, file.sha256);
				try {
					return await fetchTo(url, to);
				} catch (error) {
					if (!(error instanceof HttpError && error.status === 404)) throw error;
					log(`${file.file} is not on the mirror (${url}): asking Google Play`);
				}
			}
			await fromPlay(file.name, to);
		};
		paths.push(await downloadPinned(get, file.sha256, join(dir, file.file), { log }));
	}
	return paths;
}

/** Attempts of one APKMirror request while it answers "not now" (403, 429, 503…), before the download's own retries. */
const APKMIRROR_ATTEMPTS = 4;

/** What a header dump (`curl -D`) says in its last response: redirects come first. */
export function lastResponse(headers: string): { status: number; get(name: string): string | undefined } {
	const blocks = headers.split(/\r?\n\r?\n/).filter((b) => /^HTTP\//.test(b.trim()));
	const block = blocks.at(-1)?.trim() ?? '';
	const status = Number(block.match(/^HTTP\/[\d.]+\s+(\d{3})/)?.[1] ?? 0);
	const lines = block.split(/\r?\n/).slice(1);
	return {
		status,
		get: (name) =>
			lines
				.find((l) => l.toLowerCase().startsWith(name.toLowerCase() + ':'))
				?.slice(name.length + 1)
				.trim()
	};
}

/** A refused page's own words: its title (Cloudflare's challenge says "Just a moment..."). */
export function titleOf(html: string): string | undefined {
	return html
		.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]
		?.replace(/\s+/g, ' ')
		.trim()
		.slice(0, 120);
}

/**
 * APKMirror publishes no stable download address: each visit signs a link of its own, and only the
 * hash it shows for the file stays. The variant page links to a key page, which links to the file.
 * Through curl: the site's bot protection answers Node's fetch with 403. The same requests as the
 * old android.sh made (user agent, cookie jar, each page the next one's referer), with a browser's
 * Accept headers. A refusal names its status, Retry-After and Cloudflare's verdict, and is asked
 * again after the wait it asks for (backoffMs).
 */
export async function apkMirror(page: string, to: string, log: (line: string) => void, attempts = APKMIRROR_ATTEMPTS) {
	// https://www.apkmirror.com for every pin; the page's own origin, so a test can stand in for it.
	const site = new URL(page).origin;
	const dir = await mkdtemp(join(tmpdir(), 'apkmirror-'));
	const jar = join(dir, 'cookies');
	let request = 0;
	const curl = async (url: string, referer: string, out: string, minutes: number) => {
		const headers = join(dir, `headers-${++request}`);
		// curl's own retries cover a dropped connection; a refusal is retried below, after its wait.
		const args = [
			'-sSL',
			'--retry', '2',
			'-A', AGENT,
			'-H', 'Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
			'-H', 'Accept-Language: en-US,en;q=0.9',
			'-c', jar, '-b', jar,
			'-e', referer,
			'-D', headers,
			'-o', out,
			'-w', '%{http_code}',
			url
		];
		const { stdout } = await promisify(execFile)('curl', args, {
			timeout: minutes * 60_000,
			killSignal: 'SIGKILL',
			maxBuffer: 1024 * 1024
		}).catch((error: unknown) => {
			// curl's own words ("curl: (28) Operation timed out…") are on stderr, past the command line.
			const stderr = String((error as { stderr?: unknown }).stderr ?? '').trim();
			const killed = (error as { killed?: boolean }).killed;
			throw Error(`curl ${url}: ${killed ? `no answer within ${minutes} min (killed)` : stderr || messageOf(error)}`, { cause: error });
		});
		const status = Number(stdout.trim());
		if (status >= 200 && status < 300) return;
		const answer = existsSync(headers) ? lastResponse(await readFile(headers, 'utf8')) : undefined;
		const title = titleOf(await head(out));
		const detail = [
			answer?.get('server') && `server ${answer.get('server')}`,
			answer?.get('cf-mitigated') && `cf-mitigated ${answer.get('cf-mitigated')}`,
			title && `page "${title}"`
		]
			.filter(Boolean)
			.join(', ');
		throw new HttpError(url, status, retryAfterMs(answer?.get('retry-after')), detail);
	};
	/** One request, asked again while the site answers "not now". */
	const get = async (url: string, referer: string, out: string, minutes = 1) => {
		for (let attempt = 1; ; attempt++) {
			try {
				return await curl(url, referer, out, minutes);
			} catch (error) {
				if (!isBusy(error) || attempt >= attempts) throw error;
				const wait = backoffMs(error, attempt);
				log(`${error.message}; asking again in ${Math.round(wait / 1000)} s (${attempt} of ${attempts})`);
				await delay(wait);
			}
		}
	};
	try {
		const variantPage = join(dir, 'variant.html');
		await get(page, site + '/', variantPage);
		const key = (await readFile(variantPage, 'utf8')).match(/download\/\?key=[0-9a-f]+(?:&(?:amp;)?forcebaseapk=true)?/)?.[0];
		if (!key) throw Error(`${page}: no download key on the page`);
		const keyPage = page + key.replace(/&amp;/g, '&');
		const linkPage = join(dir, 'link.html');
		await get(keyPage, page, linkPage);
		const file = (await readFile(linkPage, 'utf8')).match(/download\.php\?id=\d+&(?:amp;)?key=[0-9a-f]+(?:&(?:amp;)?forcebaseapk=true)?/)?.[0];
		if (!file) throw Error(`${keyPage}: no file link on the page`);
		await get(`${site}/wp-content/themes/APKMirror/${file.replace(/&amp;/g, '&')}`, keyPage, to, 15);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/** The first 64 KB of a file as text (a refused page's title is near its top); empty when there is none. */
async function head(file: string): Promise<string> {
	const handle = await open(file, 'r').catch(() => undefined);
	if (!handle) return '';
	try {
		const buffer = Buffer.alloc(64 * 1024);
		const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
		return buffer.subarray(0, bytesRead).toString('utf8');
	} finally {
		await handle.close();
	}
}

/**
 * Slots android-host has for the pins of one target: a WebView pin and its other signature need
 * two, a Trichrome library and its browser two. A Play pin's base APK and splits share one slot.
 */
export const CACHE_SLOTS = 3;

/**
 * The pins a target downloads, each with the actions/cache key it is kept under: the pin's SHA-256
 * (a Play pin's: over its files'), so every job that installs the same pin shares one entry, and the
 * path cached (its file, or the folder of a Play pin's files). A pin's other signature too: which
 * one installs is only found on the device. At most CACHE_SLOTS, more fails here rather than going
 * uncached.
 */
export function cachePlan(target: AndroidTarget, cache: string): Array<{ key: string; path: string; pin: Pin }> {
	const pins = pinsFor(target).flatMap((pin) => [pin, ...(pin.alternative ? [pin.alternative] : [])]);
	if (pins.length > CACHE_SLOTS)
		throw Error(`${target.id} downloads ${pins.length} pinned files; .github/actions/android-host caches ${CACHE_SLOTS}`);
	return pins.map((pin) => ({ key: `android-pin-${pinKey(pin)}`, path: resolve(cachePath(pin, cache)), pin }));
}

if (import.meta.main) {
	const command = process.argv[2];
	const json = process.env.MYBICOCCA_TARGET;
	const { MYBICOCCA_CACHE: cache } = Env.pick({ MYBICOCCA_CACHE: true }).parse(process.env);
	// No target handed on (a job that runs no emulator.ts step): nothing to plan, nothing cached.
	const plan = json ? cachePlan(parseTarget(json), cache) : [];
	if (command === 'plan') {
		const lines = plan.flatMap(({ key, path }, i) => [`key${i + 1}=${key}`, `path${i + 1}=${path}`]);
		const text = [`count=${plan.length}`, ...lines].join('\n') + '\n';
		if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, text);
		else process.stdout.write(text);
	} else if (command === 'fetch') {
		// A file that cannot be had now is left to provisioning, which tries again and reports it in
		// the target's results: this step never fails the job.
		const have: string[] = [];
		for (const [i, { pin }] of plan.entries()) {
			try {
				// Kept only when every file's hash is the pinned one (downloadPinned).
				await fetchPin(pin, cache);
				have.push(`have${i + 1}=true`);
			} catch (error) {
				console.log(`::warning title=Pinned download::${pin.what}: ${messageOf(error).replace(/\s+/g, ' ')} (provisioning tries again)`);
			}
		}
		const text = have.join('\n') + (have.length ? '\n' : '');
		if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, text);
		else process.stdout.write(text);
	} else {
		console.error('Usage: node src/devices/android/download.ts plan|fetch   (the target in MYBICOCCA_TARGET)');
		process.exitCode = 2;
	}
}
