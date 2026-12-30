// The QR codes of a links file's previews, made as soon as the links are handed in, so that a tile has
// its code from the start and not only once the web app's report is published.
//
//   node qr.mjs <uqr's folder> <links.json> <out folder>     (writes <out>/qr/<hash>.svg)
//
// The same codes as src/publish/page/qr.ts makes on publish (a test compares them): its addresses
// (https only), its file names, uqr with its options. uqr is the package-lock.json's, checked against
// the lock's integrity by action.yml before it is unpacked; nothing else is loaded.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** The previews' addresses in a links file, each of them only when it is https. */
export function addresses(body) {
	if (!body || typeof body !== 'object' || Array.isArray(body)) return [];
	const of = (x) => (x && typeof x === 'object' && 'url' in x ? x.url : x);
	const https = (u) => {
		if (typeof u !== 'string') return false;
		try {
			return new URL(u).protocol === 'https:';
		} catch {
			return false;
		}
	};
	return [body.live, of(body.demo), of(body.dev), body.url].filter(https);
}

/** The file of an address's code. */
export const qrFile = (url) => `qr/${createHash('sha256').update(url).digest('hex').slice(0, 16)}.svg`;

/** An address's code as SVG, with qr.ts's options. */
export const qrSvg = (renderSVG, url) => renderSVG(url, { ecc: 'M', border: 2, pixelSize: 4 });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const [uqr, links, out] = process.argv.slice(2);
	const { renderSVG } = await import(pathToFileURL(join(uqr, 'dist', 'index.mjs')).href);
	mkdirSync(join(out, 'qr'), { recursive: true });
	for (const url of addresses(JSON.parse(readFileSync(links, 'utf8')))) {
		writeFileSync(join(out, qrFile(url)), qrSvg(renderSVG, url));
		console.log(`${qrFile(url)}: ${url}`);
	}
}
