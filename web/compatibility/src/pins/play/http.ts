// From Cobalt's tools/lib/src/bundles (http.ts), MIT, © Alessandro Autiero.
//
// HTTP helpers on the global fetch: small requests read whole under one deadline, and file
// downloads streamed to disk with a deadline on the response headers and on every pause in the
// body (never on the whole transfer, so a large file on a slow link is not cut off while it is
// still arriving).
import { open } from 'node:fs/promises';
import { REQUEST_TIMEOUT_MS } from './network.ts';

/** The largest body a download accepts; anything larger is refused rather than written. */
export const MAX_DOWNLOAD_BYTES = 4 * 1024 ** 3;

/** The largest body a small request reads. */
const MAX_SMALL_BODY_BYTES = 64 * 1024 ** 2;

/** The user agent of requests that do not need a specific one: the suite's name, nothing about the machine or its owner. */
export const DEFAULT_USER_AGENT = 'mybicocca-compatibility';

export interface RequestOptions {
	method?: 'GET' | 'POST';
	headers?: Record<string, string>;
	body?: string;
	timeoutMs?: number;
}

export interface SmallResponse {
	status: number;
	/** The URL after redirects. */
	url: string;
	headers: Headers;
	body: Uint8Array;
}

function withDefaults(headers: Record<string, string> | undefined): Record<string, string> {
	const out: Record<string, string> = { ...headers };
	if (!Object.keys(out).some((k) => k.toLowerCase() === 'user-agent')) out['User-Agent'] = DEFAULT_USER_AGENT;
	return out;
}

/** Sends a request and reads its whole body (redirects followed), failing after `timeoutMs` in total. */
export async function request(url: string, options: RequestOptions = {}): Promise<SmallResponse> {
	const response = await fetch(url, {
		method: options.method ?? 'GET',
		headers: withDefaults(options.headers),
		body: options.body,
		redirect: 'follow',
		signal: AbortSignal.timeout(options.timeoutMs ?? REQUEST_TIMEOUT_MS)
	});
	const declared = Number(response.headers.get('content-length') ?? '0');
	if (declared > MAX_SMALL_BODY_BYTES) {
		await response.body?.cancel();
		throw new Error(`${new URL(url).host} answered with ${declared} bytes, more than this client reads into memory`);
	}
	const body = new Uint8Array(await response.arrayBuffer());
	return { status: response.status, url: response.url, headers: response.headers, body };
}

/** The number of bytes a download wrote. */
export interface DownloadResult {
	size: number;
}

/**
 * Downloads `url` into a new file at `path` (which must not exist), following redirects. Fails on a
 * status other than 2xx, when the server stalls for `timeoutMs`, when the body exceeds
 * {@link MAX_DOWNLOAD_BYTES}, or when it ends short of a declared `Content-Length`. A partial file
 * is left for the caller to delete.
 */
export async function downloadToFile(
	url: string,
	path: string,
	headers: Record<string, string> = {},
	onProgress?: (bytes: number, total: number | null) => void,
	timeoutMs: number = REQUEST_TIMEOUT_MS
): Promise<DownloadResult> {
	const controller = new AbortController();
	let timer = setTimeout(
		() => controller.abort(new Error(`no response from ${new URL(url).host} in ${timeoutMs / 1000}s`)),
		timeoutMs
	);
	const rearm = () => {
		clearTimeout(timer);
		timer = setTimeout(
			() => controller.abort(new Error(`download from ${new URL(url).host} stalled for ${timeoutMs / 1000}s`)),
			timeoutMs
		);
	};
	const file = await open(path, 'wx');
	try {
		const response = await fetch(url, { headers: withDefaults(headers), redirect: 'follow', signal: controller.signal });
		if (response.status < 200 || response.status > 299 || !response.body) {
			await response.body?.cancel();
			throw new Error(`download from ${new URL(url).host} failed with HTTP ${response.status}`);
		}
		// fetch decodes a content-encoding, after which Content-Length no longer counts the bytes received.
		const encoding = (response.headers.get('content-encoding') ?? 'identity').toLowerCase();
		const lengthHeader = encoding === 'identity' ? response.headers.get('content-length') : null;
		const total = lengthHeader !== null && /^\d+$/.test(lengthHeader) ? Number(lengthHeader) : null;
		if (total !== null && total > MAX_DOWNLOAD_BYTES) {
			await response.body.cancel();
			throw new Error(`download from ${new URL(url).host} declares ${total} bytes, more than the ${MAX_DOWNLOAD_BYTES} accepted`);
		}
		let size = 0;
		rearm();
		for await (const chunk of response.body as AsyncIterable<Uint8Array>) {
			rearm();
			size += chunk.length;
			if (size > MAX_DOWNLOAD_BYTES) throw new Error(`download from ${new URL(url).host} exceeds ${MAX_DOWNLOAD_BYTES} bytes`);
			let written = 0;
			while (written < chunk.length) {
				const { bytesWritten } = await file.write(chunk, written, chunk.length - written);
				written += bytesWritten;
			}
			onProgress?.(size, total);
		}
		if (total !== null && size !== total) throw new Error(`download from ${new URL(url).host} ended after ${size} of ${total} bytes`);
		await file.sync();
		return { size };
	} finally {
		clearTimeout(timer);
		await file.close();
	}
}
