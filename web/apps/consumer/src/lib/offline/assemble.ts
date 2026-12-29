import { type Bundle, type IndexEntry, joinBundle } from './bundle.ts';

/*
 * A new bundle from the kept ones and the files that changed: a deploy that touches one page would
 * otherwise send every page's code again. The build is deterministic, so the result is checked
 * against the very hash a downloaded bundle is checked against (`isWhole`).
 */

/** How many files are fetched at once: as many as browsers open connections to a host without HTTP/2. */
const AT_ONCE = 6;

/**
 * What a request costs beside its file, in bytes: its headers, the round trip shared by `AT_ONCE`, and
 * that small files compress worse one by one. Uncompressed bytes, as every length here.
 */
const REQUEST_COST = 8 * 1024;

/** The files of `index` that none of the bundles holds. */
export function missingFrom(index: readonly IndexEntry[], kept: readonly Bundle[]): IndexEntry[] {
	return index.filter((entry) => !kept.some((bundle) => bundle.holds(entry)));
}

/** Whether fetching these files one by one costs less than the whole bundle. */
export function isCheaper(index: readonly IndexEntry[], missing: readonly IndexEntry[]): boolean {
	const bytes = (entries: readonly IndexEntry[]) =>
		entries.reduce((sum, [, , length]) => sum + length, 0);
	return bytes(missing) + missing.length * REQUEST_COST < bytes(index);
}

/**
 * The bundle of `index`, with what the kept ones hold from there and the rest from `fetchFile`; throws
 * when a file cannot be had or has another length than the index says.
 */
export async function assemble(
	indexBytes: Uint8Array,
	index: readonly IndexEntry[],
	kept: readonly Bundle[],
	fetchFile: (path: string) => Promise<Uint8Array>
): Promise<Uint8Array<ArrayBuffer>> {
	const bodies: Uint8Array[] = [];
	const left = index.entries();
	const work = async () => {
		for (const [at, entry] of left) {
			const [path, , length] = entry;
			const holder = kept.find((bundle) => bundle.holds(entry));
			const body = await (holder ? holder.bytesOf(entry) : fetchFile(path));
			if (body.length !== length) throw new Error(`${path} is ${body.length} bytes, not ${length}`);
			bodies[at] = body;
		}
	};
	await Promise.all(Array.from({ length: AT_ONCE }, work));
	return joinBundle(indexBytes, bodies);
}

/** Whether these bytes have the SHA-256 that `integrity` gives, as `fetch` would check it. */
export async function isWhole(bytes: Uint8Array<ArrayBuffer>, integrity: string): Promise<boolean> {
	const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
	return integrity === `sha256-${btoa(String.fromCharCode(...hash))}`;
}
