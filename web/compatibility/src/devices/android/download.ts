// Pinned files for the Android jobs, downloaded once into the cache by hash (src/download.ts), and
// APKMirror's signed links followed to the file.
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { AGENT, downloadPinned } from '../../download.ts';
import { firstLine } from '../../errors.ts';
import type { Source } from './pins.ts';

/**
 * The pinned file on disk, downloaded into `cache` if it is not there yet. The name carries the hash,
 * so a pin that changes never meets an old file.
 */
export function fetchPinned(
	pin: { sha256: string; source: Source; file: string },
	cache: string,
	log: (line: string) => void = console.log
): Promise<string> {
	const { source } = pin;
	return downloadPinned(
		source.kind === 'direct' ? source.url : (to) => apkMirror(source.page, to),
		pin.sha256,
		join(cache, 'pins', `${pin.sha256.slice(0, 16)}-${pin.file}`),
		{ log }
	);
}

/**
 * APKMirror publishes no stable download address: each visit signs a link of its own, and only the
 * hash it shows for the file stays. The variant page links to a key page, which links to the file.
 * Through curl: the site's bot protection answers Node's fetch with 403.
 */
async function apkMirror(page: string, to: string) {
	const site = 'https://www.apkmirror.com';
	const dir = await mkdtemp(join(tmpdir(), 'apkmirror-'));
	const jar = join(dir, 'cookies');
	const curl = async (url: string, referer: string, out?: string, minutes = 1) => {
		const args = ['-fsSL', '--retry', '3', '-A', AGENT, '-c', jar, '-b', jar, '-e', referer, url, ...(out ? ['-o', out] : [])];
		const { stdout } = await promisify(execFile)('curl', args, {
			timeout: minutes * 60_000,
			killSignal: 'SIGKILL',
			maxBuffer: 32 * 1024 * 1024
		}).catch((error: unknown) => {
			throw Error(`curl ${url}: ${firstLine(error)}`, { cause: error });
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
