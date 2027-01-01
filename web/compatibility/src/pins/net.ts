// The network the pin commands use, injected so that the checks can be tested against a fake one.
import { execFile } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { z } from 'zod';
import { AGENT, HttpError, backoffMs, retryAfterMs } from '../download.ts';
import { messageOf } from '../errors.ts';

export interface Net {
	fetch: typeof fetch;
	/** A page through curl with a browser's user agent: APKMirror answers Node's fetch with 403. */
	page(url: string, referer: string): Promise<string>;
}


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
	/** Tries per request: one that brought no answer in time, or a 429 or 5xx, is made again. */
	attempts?: number;
	/** The wait before the next try: what Retry-After asks, else longer each time (download.ts). */
	wait?: (error: unknown, attempt: number) => number;
	/** Each try's time limit, its body included. */
	timeoutMs?: number;
	/** Requests at once (APKMirror pages are fetched one at a time whatever this is). */
	concurrency?: number;
}

const transient = (status: number) => status === 429 || status >= 500;

/**
 * One request, and what `take` makes of its answer, tried again when either fails: on a server that says "not now" and
 * on a connection that ends half-way. What an answer says wrong is for the caller, outside: asking again would not change it.
 */
export async function ask<T>(net: Net, url: string, take: (response: Response) => T | Promise<T>, init: RequestInit = {}, options: Options = {}): Promise<T> {
	const { attempts = 3, wait = backoffMs, timeoutMs = 30_000 } = options;
	for (let attempt = 1; ; attempt++) {
		const last = attempt >= attempts;
		try {
			const response = await net.fetch(url, { redirect: 'follow', ...init, signal: AbortSignal.timeout(timeoutMs) });
			if (last || !transient(response.status)) return await take(response);
			await response.body?.cancel();
			throw new HttpError(url, response.status, retryAfterMs(response.headers.get('retry-after')));
		} catch (error) {
			if (last) throw error;
			await delay(wait(error, attempt));
		}
	}
}

/** The answer alone, its body unread: the last one, whatever its status. */
export const request = (net: Net, url: string, init?: RequestInit, options?: Options): Promise<Response> => ask(net, url, (response) => response, init, options);

/** An answer's whole text; a refusal is an HttpError. */
export async function text(net: Net, url: string, init?: RequestInit, options?: Options): Promise<string> {
	const answer = await ask(net, url, async (response) => ({ ok: response.ok, status: response.status, body: response.ok ? await response.text() : '' }), init, options);
	if (!answer.ok) throw new HttpError(url, answer.status);
	return answer.body;
}

/**
 * A third party's JSON answer, checked against a schema of the fields that are read, so that a
 * changed answer fails here by name rather than as an odd pin further on.
 */
export async function json<Schema extends z.ZodType>(
	net: Net,
	url: string,
	schema: Schema,
	init?: RequestInit,
	options?: Options
): Promise<z.output<Schema>> {
	const parsed = schema.safeParse(JSON.parse(await text(net, url, init, options)));
	if (!parsed.success) throw Error(`${url}: unexpected answer: ${z.prettifyError(parsed.error)}`);
	return parsed.data;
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
