// QR codes of the previews' addresses, for the page's tiles on a wide window: made here, when the page
// is written (publish and report-start), with uqr (MIT, pinned in package-lock.json), so that the
// page gets a picture and runs no encoder, nor asks any service for one.
//
// On R2, beside the pull request's page: `qr/<hash>.svg`, one for each address, and `qr.json`, which
// maps each address to its picture. The addresses are the previews' (links/*.json, written by
// .github/actions/pr-page), https only; a code is made once per address.
import { createHash } from 'node:crypto';
import { renderSVG } from 'uqr';
import { z } from 'zod';
import { type R2Store, UNCACHED, keys } from '../store.ts';

const Url = z.url({ protocol: /^https$/ });
const Links = z.object({ live: z.unknown(), demo: z.unknown(), dev: z.unknown(), url: z.unknown() }).partial();

/** The previews' addresses in a links file, each of them only when it is https. */
export function addresses(body: unknown) {
	const found = Links.safeParse(body);
	if (!found.success) return [];
	const { live, demo, dev, url } = found.data;
	const of = (x: unknown) => (x && typeof x === 'object' && 'url' in x ? x.url : x);
	return [live, of(demo), of(dev), url].filter((u): u is string => Url.safeParse(u).success);
}

/** The file of an address's code. */
export const qrFile = (url: string) => `qr/${createHash('sha256').update(url).digest('hex').slice(0, 16)}.svg`;

/** An address's code as SVG: medium error correction, as a phone's camera reads it off a screen. */
export const qrSvg = (url: string) => renderSVG(url, { ecc: 'M', border: 2, pixelSize: 4 });

/** Makes the codes of the pull request's preview addresses there are now, and qr.json. */
export async function putQrCodes(store: Pick<R2Store, 'get' | 'put'>, pr: number) {
	const prefix = keys.pr(pr);
	const urls = new Set<string>();
	for (const name of ['web', 'android', 'landing']) {
		const stored = await store.get(`${prefix}/links/${name}.json`);
		if (!stored) continue;
		try {
			for (const url of addresses(JSON.parse(stored.body.toString('utf8')))) urls.add(url);
		} catch {
			// a links file that is no JSON names no address
		}
	}
	const map: Record<string, string> = {};
	for (const url of urls) {
		const file = qrFile(url);
		if (!(await store.get(`${prefix}/${file}`))) await store.put(`${prefix}/${file}`, qrSvg(url), { type: 'image/svg+xml' });
		map[url] = file;
	}
	await store.put(`${prefix}/qr.json`, JSON.stringify(map), { cacheControl: UNCACHED });
	return map;
}
