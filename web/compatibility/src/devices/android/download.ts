// Downloads pinned files once, by hash. A file whose SHA-256 differs from its pin is deleted and the
// run stops: a pin is only ever changed by the weekly pin job's pull request.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { promisify } from 'node:util';
import type { Source } from './pins.ts';

/** Where pinned files are kept between runs: CI caches this folder, keyed by pins.ts. */
export function cacheDir(env: NodeJS.ProcessEnv = process.env): string {
	return env.MYBICOCCA_CACHE ?? join(env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'mybicocca');
}

export async function sha256(file: string): Promise<string> {
	const hash = createHash('sha256');
	await pipeline(createReadStream(file), hash);
	return hash.digest('hex');
}

/**
 * The pinned file on disk, downloaded if it is not cached yet. The name carries the hash, so a pin
 * that changes never meets an old file.
 */
export async function fetchPinned(
	pin: { sha256: string; source: Source; file: string },
	log: (line: string) => void = console.log
): Promise<string> {
	const dir = join(cacheDir(), 'pins');
	await mkdir(dir, { recursive: true });
	const path = join(dir, `${pin.sha256.slice(0, 16)}-${pin.file}`);
	if (existsSync(path) && (await sha256(path)) === pin.sha256) return path;
	const partial = path + '.partial';
	await rm(partial, { force: true });
	for (let attempt = 1; ; attempt++) {
		try {
			log(`Downloading ${pin.file} (attempt ${attempt})`);
			if (pin.source.kind === 'direct') await download(pin.source.url, partial);
			else await apkMirror(pin.source.page, partial);
			break;
		} catch (error) {
			await rm(partial, { force: true });
			if (attempt === 3) throw error;
			await new Promise((done) => setTimeout(done, 5000 * attempt));
		}
	}
	const actual = await sha256(partial);
	if (actual !== pin.sha256) {
		await rm(partial, { force: true });
		throw Error(`${pin.file}: SHA-256 ${actual}, pinned ${pin.sha256}`);
	}
	await rename(partial, path);
	return path;
}

async function download(url: string, to: string, headers: Record<string, string> = {}) {
	const response = await fetch(url, { headers, redirect: 'follow', signal: AbortSignal.timeout(15 * 60_000) });
	if (!response.ok || !response.body) throw Error(`${url}: HTTP ${response.status}`);
	await pipeline(Readable.fromWeb(response.body as WebReadableStream<Uint8Array>), createWriteStream(to));
}

/**
 * APKMirror publishes no stable download address: each visit signs a link of its own, and only the
 * hash it shows for the file stays. The variant page links to a key page, which links to the file.
 * Through curl, as android.sh did: the site's bot protection answers Node's fetch with 403.
 */
export async function apkMirror(page: string, to: string) {
	const site = 'https://www.apkmirror.com';
	const dir = await mkdtemp(join(tmpdir(), 'apkmirror-'));
	const jar = join(dir, 'cookies');
	const agent = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
	const curl = async (url: string, referer: string, out?: string, minutes = 1) => {
		const args = ['-fsSL', '--retry', '3', '-A', agent, '-c', jar, '-b', jar, '-e', referer, url, ...(out ? ['-o', out] : [])];
		const { stdout } = await promisify(execFile)('curl', args, {
			timeout: minutes * 60_000,
			killSignal: 'SIGKILL',
			maxBuffer: 32 * 1024 * 1024
		}).catch((error: Error) => {
			throw Error(`curl ${url}: ${error.message.split('\n')[0]}`, { cause: error });
		});
		return stdout;
	};
	try {
		const variant = await curl(page, site + '/');
		const key = variant.match(/download\/\?key=[0-9a-f]+(?:&(?:amp;)?forcebaseapk=true)?/)?.[0];
		if (!key) throw Error(`${page}: no download key on the page`);
		const keyPage = page + key.replace(/&amp;/g, '&');
		const linkPage = await curl(keyPage, page);
		const file = linkPage.match(/download\.php\?id=\d+&(?:amp;)?key=[0-9a-f]+(?:&(?:amp;)?forcebaseapk=true)?/)?.[0];
		if (!file) throw Error(`${keyPage}: no file link on the page`);
		await curl(`${site}/wp-content/themes/APKMirror/${file.replace(/&amp;/g, '&')}`, keyPage, to, 15);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}
