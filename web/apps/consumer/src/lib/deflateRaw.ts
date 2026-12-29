/*
 * Raw DEFLATE, as zip entries and calendar links hold it. The browser's compression streams take it
 * from Chrome 103 and Safari 16.4 (Safari before has no compression streams at all): older ones
 * load a small inflater and deflater instead, only when they need it.
 */

/** Whether the browser's compression streams take raw DEFLATE. */
function native(): boolean {
	try {
		new DecompressionStream('deflate-raw');
		return true;
	} catch {
		return false;
	}
}

/** The bytes `stream` gives, as one array; a RangeError once there are more than `limit`. */
async function collect(
	stream: ReadableStream<Uint8Array>,
	limit: number
): Promise<Uint8Array<ArrayBuffer>> {
	const reader = stream.getReader();
	const chunks: Uint8Array[] = [];
	let length = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		length += value.length;
		if (length > limit) {
			await reader.cancel();
			throw new RangeError('Too large');
		}
		chunks.push(value);
	}
	return joined(chunks, length);
}

function joined(chunks: Uint8Array[], length: number): Uint8Array<ArrayBuffer> {
	const out = new Uint8Array(length);
	let offset = 0;
	for (const chunk of chunks) {
		out.set(chunk, offset);
		offset += chunk.length;
	}
	return out;
}

function piped(bytes: Uint8Array, transform: CompressionStream | DecompressionStream) {
	const source = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream();
	return source.pipeThrough(transform as ReadableWritablePair<Uint8Array, Uint8Array>);
}

/** `bytes` compressed as raw DEFLATE. */
export async function deflateRaw(bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
	if (native()) {
		return collect(piped(bytes, new CompressionStream('deflate-raw')), Number.POSITIVE_INFINITY);
	}
	const { deflateSync } = await import('fflate');
	const compressed = deflateSync(bytes);
	return joined([compressed], compressed.length);
}

/**
 * `bytes` inflated from raw DEFLATE. Throws on bytes that aren't, and a RangeError once the result
 * would be longer than `limit`, before it is all inflated.
 */
export async function inflateRaw(
	bytes: Uint8Array,
	limit = Number.POSITIVE_INFINITY
): Promise<Uint8Array<ArrayBuffer>> {
	if (native()) return collect(piped(bytes, new DecompressionStream('deflate-raw')), limit);
	const { Inflate } = await import('fflate');
	const chunks: Uint8Array[] = [];
	let length = 0;
	const inflater = new Inflate((chunk) => {
		length += chunk.length;
		if (length > limit) throw new RangeError('Too large');
		chunks.push(chunk);
	});
	inflater.push(bytes, true);
	return joined(chunks, length);
}
