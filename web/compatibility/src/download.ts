// Downloads of pinned files: streamed to disk, retried, and kept only when their SHA-256 is the one
// pinned. A pin is only ever changed by the weekly pins job's pull request, so a mismatch stops the
// run. Files are hashed as streams: browser archives run to hundreds of MB.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { setTimeout as delay } from 'node:timers/promises';
import { messageOf } from './errors.ts';
import { LONGEST, QUIET, SetupStopped } from './setup/steadily.ts';

/** A browser's user agent, for the sites that refuse Node's own requests (APKMirror answers them with 403). */
export const AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

/**
 * A server's refusal: its status, how long it asked to be left alone (Retry-After, in ms), and what
 * else it said (the bot protection's own header, the page's title).
 */
export class HttpError extends Error {
	readonly status: number;
	readonly retryAfter?: number;
	constructor(url: string, status: number, retryAfter?: number, detail = '') {
		super(`${url}: HTTP ${status}${detail ? ` (${detail})` : ''}${retryAfter === undefined ? '' : `, Retry-After ${Math.round(retryAfter / 1000)} s`}`);
		this.name = 'HttpError';
		this.status = status;
		this.retryAfter = retryAfter;
	}
}

/** Retry-After in ms, from its seconds or its HTTP date; undefined when absent or unreadable. */
export function retryAfterMs(value: string | null | undefined, now = Date.now()): number | undefined {
	const text = value?.trim();
	if (!text) return undefined;
	if (/^\d+$/.test(text)) return Number(text) * 1000;
	const at = Date.parse(text);
	return Number.isNaN(at) ? undefined : Math.max(0, at - now);
}

/**
 * Statuses that say "not now" rather than "no": a refusal (APKMirror's bot protection answers many
 * runners at once with 403), too many requests, and a server busy or down for a while.
 */
const BUSY = new Set([403, 408, 429, 500, 502, 503, 504]);

/** Whether a failure is a server saying "not now", worth asking again after a wait. */
export function isBusy(error: unknown): error is HttpError {
	return error instanceof HttpError && BUSY.has(error.status);
}

/** The longest wait between two attempts, whatever Retry-After asks. */
const LONGEST_WAIT = 5 * 60_000;

/**
 * How long to wait before attempt `attempt + 1` after a failure. A busy server's Retry-After when it
 * sends one, else 15 s doubled at each attempt with jitter (so jobs refused together do not come back
 * together); any other failure, 5 s more at each attempt.
 */
export function backoffMs(error: unknown, attempt: number, random = Math.random): number {
	if (!isBusy(error)) return 5000 * attempt;
	if (error.retryAfter !== undefined) return Math.min(LONGEST_WAIT, Math.max(1000, error.retryAfter));
	const base = 15_000 * 2 ** (attempt - 1);
	return Math.min(LONGEST_WAIT, Math.round(base * (0.5 + random())));
}

/** A file's SHA-256, in hex. */
export async function sha256Of(file: string): Promise<string> {
	const hash = createHash('sha256');
	await pipeline(createReadStream(file), hash);
	return hash.digest('hex');
}

/** A file came whose SHA-256 is not the pinned one: never asked for again, never worked around. */
export class WrongHash extends Error {}

/** A download that brought nothing for a while, or took too long in all. */
class Stalled extends Error {}

export interface DownloadOptions {
	/** Attempts before the download fails. */
	retries?: number;
	/** How long an attempt of a plain download may bring nothing, and take in all. The second past either ends the setup (setup/steadily.ts). */
	quiet?: number;
	longest?: number;
	log?: (line: string) => void;
}

/**
 * The pinned file at `dest`, downloaded unless the file there already has the pinned hash. `source`
 * is an address, or what writes the file itself (a site that signs a fresh link at each visit).
 */
export async function downloadPinned(
	source: string | ((to: string) => Promise<void>),
	sha256: string,
	dest: string,
	{ retries = 3, quiet = QUIET, longest = LONGEST, log = console.log }: DownloadOptions = {}
): Promise<string> {
	const pinned = sha256.toLowerCase();
	if (existsSync(dest)) {
		if ((await sha256Of(dest)) === pinned) return dest;
		await rm(dest, { force: true });
	}
	await mkdir(dirname(dest), { recursive: true });
	const partial = dest + '.partial';
	await rm(partial, { force: true });
	const get = typeof source === 'string' ? (to: string) => fetchTo(source, to, { quiet, longest }) : source;
	let stalled = 0;
	for (let attempt = 1; ; attempt++) {
		try {
			log(`Downloading ${basename(dest)} (attempt ${attempt})`);
			await get(partial);
			break;
		} catch (error) {
			await rm(partial, { force: true });
			if (error instanceof Stalled && ++stalled === 2) throw new SetupStopped(`${error.message}, twice`);
			if (attempt >= retries) throw error;
			const wait = backoffMs(error, attempt);
			log(`${messageOf(error)}; trying again in ${Math.round(wait / 1000)} s`);
			await delay(wait);
		}
	}
	const actual = await sha256Of(partial);
	if (actual !== pinned) {
		await rm(partial, { force: true });
		throw new WrongHash(`${basename(dest)}: SHA-256 ${actual}, but ${sha256} is pinned`);
	}
	await rename(partial, dest);
	return dest;
}

/** One file from an address into `to`; a refusal is an HttpError, with its Retry-After. Given up when nothing comes for `quiet`, or it takes `longest`. */
export async function fetchTo(url: string, to: string, { quiet = QUIET, longest = LONGEST }: Pick<DownloadOptions, 'quiet' | 'longest'> = {}) {
	const stop = new AbortController();
	const giveUp = (why: string, after: number) => setTimeout(() => stop.abort(new Stalled(`${url} ${why} ${Math.round(after / 1000)} s`)), after);
	const still = giveUp('brought nothing for', quiet);
	const whole = giveUp('was not through after', longest);
	try {
		const response = await fetch(url, { redirect: 'follow', signal: stop.signal });
		if (!response.ok || !response.body) throw new HttpError(url, response.status, retryAfterMs(response.headers.get('retry-after')));
		const body = Readable.fromWeb(response.body as WebReadableStream<Uint8Array>);
		body.on('data', () => still.refresh());
		await pipeline(body, createWriteStream(to));
	} catch (error) {
		// However the stream words its end.
		throw stop.signal.aborted ? stop.signal.reason : error;
	} finally {
		clearTimeout(still);
		clearTimeout(whole);
	}
}
