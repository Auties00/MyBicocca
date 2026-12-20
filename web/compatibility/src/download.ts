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

/** A browser's user agent, for the sites that refuse Node's own requests (APKMirror answers them with 403). */
export const AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

/** A file's SHA-256, in hex. */
export async function sha256Of(file: string): Promise<string> {
	const hash = createHash('sha256');
	await pipeline(createReadStream(file), hash);
	return hash.digest('hex');
}

export interface DownloadOptions {
	/** Attempts before the download fails. */
	retries?: number;
	/** How long one attempt of a plain download may take. */
	timeout?: number;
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
	{ retries = 3, timeout = 15 * 60_000, log = console.log }: DownloadOptions = {}
): Promise<string> {
	const pinned = sha256.toLowerCase();
	if (existsSync(dest)) {
		if ((await sha256Of(dest)) === pinned) return dest;
		await rm(dest, { force: true });
	}
	await mkdir(dirname(dest), { recursive: true });
	const partial = dest + '.partial';
	await rm(partial, { force: true });
	const get = typeof source === 'string' ? (to: string) => fetchTo(source, to, timeout) : source;
	for (let attempt = 1; ; attempt++) {
		try {
			log(`Downloading ${basename(dest)} (attempt ${attempt})`);
			await get(partial);
			break;
		} catch (error) {
			await rm(partial, { force: true });
			if (attempt >= retries) throw error;
			await delay(5000 * attempt);
		}
	}
	const actual = await sha256Of(partial);
	if (actual !== pinned) {
		await rm(partial, { force: true });
		throw Error(`${basename(dest)}: SHA-256 ${actual}, but ${sha256} is pinned`);
	}
	await rename(partial, dest);
	return dest;
}

async function fetchTo(url: string, to: string, timeout: number) {
	const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(timeout) });
	if (!response.ok || !response.body) throw Error(`${url}: HTTP ${response.status}`);
	await pipeline(Readable.fromWeb(response.body as WebReadableStream<Uint8Array>), createWriteStream(to));
}
