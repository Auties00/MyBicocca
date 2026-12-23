/*
 * Many files as one: what the service worker keeps for offline use. A browser pays for every entry of
 * its cache (Firefox on a phone about a tenth of a second each), so hundreds of files are kept as a
 * single one and cut out of it when they are asked for.
 *
 * Layout: MAGIC, the index's length in bytes (32 bits, little-endian), the index (JSON, an
 * `IndexEntry` per file), then the files one after the other in the index's order. The build also
 * writes the index alone, beside the bundle: with it, a bundle can be put together from an older one
 * and the files that changed (assemble.ts).
 */

/** The format, its version included: a layout that readers of this one would misread needs another. */
const MAGIC = 'MBB1';
const FAMILY = 'MBB';
const HEAD = 8;

/** `hash` is of the content, for a file whose path does not already carry one. */
export type IndexEntry = [path: string, type: string, length: number, hash?: string];

export interface BundleFile {
	/** Relative to the app's base path. */
	path: string;
	/** Its Content-Type. */
	type: string;
	body: Uint8Array;
	hash?: string;
}

/** A bundle written in another version of the format: whole for all we know, only not readable here. */
export class UnknownFormat extends Error {}

/** The index of a bundle of these files. The same files in the same order give the same bytes. */
export function packIndex(files: readonly BundleFile[]): Uint8Array<ArrayBuffer> {
	const index = files.map(({ path, type, body, hash }): IndexEntry =>
		hash ? [path, type, body.length, hash] : [path, type, body.length]
	);
	return new TextEncoder().encode(JSON.stringify(index));
}

/** Reads an index; throws when it is not one. */
export function parseIndex(bytes: Uint8Array): IndexEntry[] {
	const index: unknown = JSON.parse(new TextDecoder().decode(bytes));
	const valid = (entry: unknown) =>
		Array.isArray(entry) &&
		typeof entry[0] === 'string' &&
		typeof entry[1] === 'string' &&
		Number.isSafeInteger(entry[2]) &&
		entry[2] >= 0;
	if (!Array.isArray(index) || !index.every(valid)) throw new Error('Not a bundle’s index');
	return index as IndexEntry[];
}

/** A bundle from its index and its files' bodies, in the index's order. */
export function joinBundle(
	index: Uint8Array,
	bodies: readonly Uint8Array[]
): Uint8Array<ArrayBuffer> {
	const size = bodies.reduce((sum, body) => sum + body.length, HEAD + index.length);
	const bundle = new Uint8Array(size);
	bundle.set(new TextEncoder().encode(MAGIC));
	new DataView(bundle.buffer).setUint32(4, index.length, true);
	let at = HEAD;
	for (const part of [index, ...bodies]) {
		bundle.set(part, at);
		at += part.length;
	}
	return bundle;
}

/** What tells a file's content apart: its hash, or the path that carries one. */
const contentOf = ([path, , , hash]: IndexEntry) => (hash ? `#${hash}` : path);

export interface Bundle {
	has(path: string): boolean;
	/**
	 * The file, or undefined when the bundle holds none of that name. It is read before the answer is
	 * given, and rejects when it cannot be: an answer whose body failed later could not be replaced.
	 */
	read(path: string, cacheControl: string): Promise<Response | undefined>;
	/** Whether it holds a file of the same content, under whatever name, as another bundle's index has it. */
	holds(entry: IndexEntry): boolean;
	/** That file's bytes. */
	bytesOf(entry: IndexEntry): Promise<Uint8Array>;
}

/**
 * Opens a kept bundle; throws when it is not whole, or `UnknownFormat`. `inMemory`: read whole at
 * once, for one whose files are asked for by the dozen, or else only its index, and each file as it
 * is asked for.
 */
export async function openBundle(kept: Response, inMemory: boolean): Promise<Bundle> {
	const body = inMemory ? new Uint8Array(await kept.arrayBuffer()) : await kept.blob();
	const total = body instanceof Blob ? body.size : body.length;
	const read = async (from: number, to: number) => {
		const part =
			body instanceof Blob
				? new Uint8Array(await body.slice(from, to).arrayBuffer())
				: body.subarray(from, to);
		if (part.length !== to - from) throw new Error('The bundle was cut short');
		return part;
	};
	const head = await read(0, HEAD);
	const magic = new TextDecoder().decode(head.subarray(0, 4));
	if (magic !== MAGIC)
		throw magic.startsWith(FAMILY) ? new UnknownFormat(magic) : new Error('Not a bundle');
	let at = HEAD + new DataView(head.buffer, head.byteOffset).getUint32(4, true);
	const files = new Map<string, { from: number; to: number; type: string }>();
	const contents = new Map<string, { from: number; to: number }>();
	for (const entry of parseIndex(await read(HEAD, at))) {
		const [path, type, length] = entry;
		const file = { from: at, to: at + length, type };
		files.set(path, file);
		contents.set(contentOf(entry), file);
		at += length;
	}
	if (at !== total) throw new Error(`A bundle of ${at} bytes is ${total} long`);
	const same = (entry: IndexEntry) => {
		const file = contents.get(contentOf(entry));
		return file && file.to - file.from === entry[2] ? file : undefined;
	};
	return {
		has: (path) => files.has(path),
		async read(path, cacheControl) {
			const file = files.get(path);
			return (
				file &&
				new Response(await read(file.from, file.to), {
					headers: { 'Content-Type': file.type, 'Cache-Control': cacheControl }
				})
			);
		},
		holds: (entry) => !!same(entry),
		bytesOf(entry) {
			const file = same(entry);
			if (!file) return Promise.reject(new Error(`${entry[0]} is not in the bundle`));
			return read(file.from, file.to);
		}
	};
}
