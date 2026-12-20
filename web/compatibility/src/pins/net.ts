// The network the pin commands use, injected so that the checks can be tested against a fake one.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { z } from 'zod';
import { messageOf } from '../errors.ts';

export interface Net {
	fetch: typeof fetch;
	/** A page through curl with a browser's user agent: APKMirror answers Node's fetch with 403. */
	page(url: string, referer: string): Promise<string>;
}

const AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

export const realNet: Net = {
	fetch: (input, init) => fetch(input, init),
	async page(url, referer) {
		const { stdout } = await promisify(execFile)(
			'curl',
			['-fsSL', '--retry', '3', '-A', AGENT, '-e', referer, url],
			{ timeout: 2 * 60_000, killSignal: 'SIGKILL', maxBuffer: 32 * 1024 * 1024 }
		).catch((error: unknown) => {
			throw Error(`curl ${url}: ${messageOf(error).split('\n')[0]}`, { cause: error });
		});
		return stdout;
	}
};

export interface Options {
	/** Tries per request: a network error, 429 or 5xx is tried again. */
	attempts?: number;
	/** The wait before the second try, doubled for each next one. */
	backoffMs?: number;
	/** Each try's time limit. */
	timeoutMs?: number;
	/** Requests at once (APKMirror pages are fetched one at a time whatever this is). */
	concurrency?: number;
}

const transient = (status: number) => status === 429 || status >= 500;

/** A fetch tried again on transient failures; the last response, or the last error. */
export async function request(net: Net, url: string, init: RequestInit = {}, options: Options = {}): Promise<Response> {
	const { attempts = 3, backoffMs = 2000, timeoutMs = 30_000 } = options;
	for (let attempt = 1; ; attempt++) {
		try {
			const response = await net.fetch(url, { redirect: 'follow', ...init, signal: AbortSignal.timeout(timeoutMs) });
			if (!transient(response.status) || attempt >= attempts) return response;
			await response.body?.cancel();
		} catch (error) {
			if (attempt >= attempts) throw error;
		}
		await new Promise((done) => setTimeout(done, backoffMs * 2 ** (attempt - 1)));
	}
}

/**
 * A third party's JSON answer, checked against a schema of the fields that are read, so that a
 * changed answer fails here by name rather than as an odd pin further on.
 */
export async function json<Schema extends z.ZodType>(
	net: Net,
	url: string,
	schema: Schema,
	init: RequestInit = {},
	options: Options = {}
): Promise<z.output<Schema>> {
	const response = await request(net, url, init, options);
	if (!response.ok) throw Error(`${url}: HTTP ${response.status}`);
	const parsed = schema.safeParse(await response.json());
	if (!parsed.success) throw Error(`${url}: unexpected answer: ${z.prettifyError(parsed.error)}`);
	return parsed.data;
}

export async function text(net: Net, url: string): Promise<string> {
	const response = await request(net, url);
	if (!response.ok) throw Error(`${url}: HTTP ${response.status}`);
	return response.text();
}

/** `bytes 0-0/12345` → 12345. */
function totalOfRange(header: string | null): number | undefined {
	const total = header?.match(/\/(\d+)\s*$/)?.[1];
	return total ? Number(total) : undefined;
}

/**
 * Whether an address answers, and the size it declares, without downloading it: a HEAD, then a GET
 * of the first byte when HEAD is refused (signed storage links often allow GET only) or names no
 * size. A server that ignores the range is cut off at once.
 */
export async function probe(net: Net, url: string, options: Options = {}): Promise<{ status: number; size?: number }> {
	const head = await request(net, url, { method: 'HEAD' }, options);
	const length = Number(head.headers.get('content-length') ?? NaN);
	if (head.ok && length > 0) return { status: head.status, size: length };
	const ranged = await request(net, url, { headers: { Range: 'bytes=0-0' } }, options);
	await ranged.body?.cancel();
	const size =
		ranged.status === 206
			? totalOfRange(ranged.headers.get('content-range'))
			: ranged.ok
				? Number(ranged.headers.get('content-length') ?? NaN) || undefined
				: undefined;
	if (ranged.ok) return { status: ranged.status, ...(size ? { size } : {}) };
	return { status: head.ok ? head.status : ranged.status };
}
