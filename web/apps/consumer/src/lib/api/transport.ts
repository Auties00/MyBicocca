import { anySignal } from '#lib/api/signals.ts';
import {
	RelayHeader,
	decodeSetCookies,
	relayPath,
	type AutologinRequest
} from '@mybicocca/relay/protocol';
import { moodleAutologin } from './auth/moodleAutologin.ts';
import { CookieJar } from './cookies.ts';
import { beforeSent, NetworkError, RelayError } from './errors.ts';
import { askHealth, type CheckedService, type HealthReport } from './health.ts';
import { RateBudget } from './rateBudget.ts';
import { networkError, reached } from './reach.ts';
import { routeOf } from './routes.ts';

export interface TransportOptions {
	/**
	 * The session's cookies, sent through the relay and updated from its answers. Without one, each
	 * request gets a jar of its own, so cookies still travel along its redirects.
	 */
	jar?: CookieJar;
	/**
	 * `follow` (the default) follows redirects like `fetch`, but takes no body to another host;
	 * `manual` returns them, `Location` readable. A request's own `redirect: 'manual'` overrides it.
	 */
	redirect?: 'follow' | 'manual';
	/**
	 * For the whole redirect chain; Esse3 needs 60 s, everything else 30 s. A request with a body
	 * gets more on top, by its size, so an upload on a slow link isn't cut off.
	 */
	timeoutMs?: number;
	/** Aborts every request made with this fetch, such as when a sign-in runs out of time. */
	signal?: AbortSignal;
	/**
	 * On a host that limits its requests in flight, counts this fetch's apart from the others and
	 * lets `limit` of them through at once: for many small requests that must not queue behind
	 * the host's usual two.
	 */
	lane?: Lane;
	/** The browser's `fetch`, replaced in tests. */
	fetch?: typeof fetch;
}

export interface Lane {
	name: string;
	limit: number;
}

/**
 * How an account's clients reach the services: the live network (through the relay where
 * needed) or, for the demo account, the fixtures that stand in for every server.
 */
export interface Transport {
	fetch(options?: TransportOptions): typeof fetch;
	/** Mints a fresh `MoodleSession` from the mobile tokens; throws `MoodleSessionRenewalError` on refusal. */
	autologin(request: AutologinRequest): Promise<string>;
	/** Whether `service` is up, asked anew; for `serviceHealth` (data/serviceHealth.ts), which shares it. */
	health(service: CheckedService): Promise<HealthReport>;
}

/** In the demo a request meant for a service fails here, unsent: `demoTransport` answers instead. */
const unsent = async (): Promise<never> => {
	throw new Error('The demo asks no service for anything');
};

export const liveTransport: Transport = __DEMO__
	? { fetch: () => unsent, autologin: unsent, health: unsent }
	: {
			fetch: (options) => createFetch(options),
			autologin: (request) => moodleAutologin(request),
			health: askHealth
		};

const MAX_REDIRECTS = 10;

/**
 * Headers browsers refuse to send from scripts; the relay takes them prefixed, direct requests
 * lose them. Firefox would send a scripted User-Agent and list it in the preflight, which
 * Affluences answers with a 403.
 */
const FORBIDDEN = ['cookie', 'origin', 'user-agent', 'referer'] as const;

/** The headers that carry a key: `user-identifier` is the library account's. */
const KEYS = ['authorization', 'user-identifier'] as const;

const ESSE3_HOST = 's3w.si.unimib.it';

/**
 * At most this many requests in flight per host, to go easy on the university's servers. Each
 * host has its own count, so a slow EasyStaff timetable never holds Esse3 back.
 */
const HOST_LIMITS: Readonly<Record<string, number>> = {
	[ESSE3_HOST]: 5,
	'gestioneorari.didattica.unimib.it': 2
};

/** The hosts that count requests, with what their answers say is left. */
const HOST_BUDGETS: Readonly<Record<string, RateBudget>> = { [ESSE3_HOST]: new RateBudget() };

/** Statuses after which a GET is sent once more: the server failed, perhaps only for a moment. */
const RETRIED_STATUSES: ReadonlySet<number> = new Set([500, 502, 503, 504]);
const RETRY_DELAY_MS = 800;
/** The slowest upload worth waiting for, in bytes per millisecond: about 32 kB/s. */
const SLOWEST_UPLOAD = 32;

interface Hop {
	method: string;
	headers: Headers;
	body: BodyInit | null | undefined;
}

/**
 * A `fetch` for the SDK clients with `fetch` semantics on top of the relay: hosts without CORS
 * are reached through it, with the cookie jar, the headers browsers forbid and the redirects
 * handled here; the rest go straight to the host. `response.url` is the URL that answered, which
 * the SDK's scrapers resolve links against. A GET the server fails with a 5xx is sent once more.
 */
export function createFetch(options: TransportOptions = {}): typeof fetch {
	const send = options.fetch ?? ((input, init) => fetch(input, init));
	return async (input, init = {}) => {
		const url = new URL(input instanceof Request ? input.url : String(input));
		const headers = new Headers(init.headers);
		const forbidden = new Map<string, string>();
		for (const name of FORBIDDEN) {
			const value = headers.get(name);
			if (value !== null) forbidden.set(name, value);
			headers.delete(name);
		}
		const jar = options.jar ?? new CookieJar();
		const follow = (init.redirect ?? options.redirect ?? 'follow') !== 'manual';
		const method = (init.method ?? 'GET').toUpperCase();
		const timeoutMs =
			(options.timeoutMs ?? 30_000) + Math.ceil(bodySize(init.body) / SLOWEST_UPLOAD);
		const callerSignals = [options.signal, init.signal].filter(
			(item): item is AbortSignal => item instanceof AbortSignal
		);
		/* The timeout starts once the request may leave: a wait for the quota isn't the server's. */
		const attempt = () =>
			admitted(url.hostname, anySignal(callerSignals), async () => {
				// What may change something goes out only where it is known to arrive: a browser that says it is
				// offline could not tell afterwards whether it did.
				if (method !== 'GET' && !(await reached()))
					throw beforeSent(new NetworkError('Offline', { offline: true }));
				return chain(
					send,
					url,
					{ method, headers: new Headers(headers), body: init.body },
					{
						forbidden,
						jar,
						follow,
						lane: options.lane,
						signal: anySignal(callerSignals, timeoutMs)
					}
				);
			});

		const response = await attempt();
		if (method !== 'GET' || !RETRIED_STATUSES.has(response.status) || carriesPassword(headers))
			return response;
		await response.body?.cancel();
		await pause(RETRY_DELAY_MS, callerSignals);
		return attempt();
	};
}

/** Sends `first` and, unless told not to, the requests its redirects lead to. */
async function chain(
	send: typeof fetch,
	start: URL,
	first: Hop,
	context: {
		forbidden: ReadonlyMap<string, string>;
		jar: CookieJar;
		follow: boolean;
		lane?: Lane;
		signal: AbortSignal;
	}
): Promise<Response> {
	let url = start;
	let { method, body } = first;
	const { headers } = first;
	for (let hop = 0; ; hop++) {
		const hopInit: RequestInit = {
			method,
			headers,
			body,
			signal: context.signal,
			cache: 'no-store'
		};
		// Cookies the SDK set itself (Planning's filters) belong to the host it addressed.
		const tunneled = new Map(context.forbidden);
		if (url.origin !== start.origin) tunneled.delete('cookie');
		const response =
			routeOf(url) === 'direct'
				? await direct(send, url, hopInit)
				: await relayed(send, url, hopInit, tunneled, context.jar, context.lane);
		const location = response.headers.get('location');
		if (!context.follow || location === null || !isRedirect(response.status))
			return withUrl(response, url);
		const next = new URL(location, url);
		if (next.protocol !== 'https:') return withUrl(response, url);
		const becomesGet =
			response.status === 303 ||
			((response.status === 301 || response.status === 302) && method === 'POST');
		// What a request carries, a password perhaps, is for the host it was sent to.
		if (next.origin !== url.origin && hasBody(body) && !becomesGet) return withUrl(response, url);
		if (hop === MAX_REDIRECTS) throw new NetworkError(`Too many redirects from ${start.origin}`);
		await response.body?.cancel();
		if (becomesGet) {
			method = 'GET';
			body = undefined;
			headers.delete('content-type');
		}
		// A key is for the host it was sent to; `fetch` drops only the first of them.
		if (next.origin !== url.origin) {
			for (const name of KEYS) headers.delete(name);
		}
		url = next;
	}
}

/** A sign-in's own request: sending it twice would count as two failed attempts at the IdP. */
function carriesPassword(headers: Headers): boolean {
	return headers.get('authorization')?.startsWith('Basic ') === true;
}

/**
 * Whether the relay must not send this on twice, should the browser repeat it by itself: whatever may
 * change something, and a password, which counts as a try each time. The timetable only reads by POST.
 */
function goesOnce(method: string | undefined, url: URL, headers: Headers): boolean {
	if (method === 'GET' || method === undefined) return carriesPassword(headers);
	return !url.pathname.startsWith('/PortaleStudentiUnimib/');
}

/** Of random bytes: `crypto.randomUUID` is missing in Chrome 91. */
function randomKey(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function hasBody(body: BodyInit | null | undefined): boolean {
	return body !== null && body !== undefined;
}

/** The bytes `body` sends, as far as they are known before sending it. */
function bodySize(body: BodyInit | null | undefined): number {
	if (body === null || body === undefined) return 0;
	if (typeof body === 'string') return body.length;
	if (body instanceof Blob) return body.size;
	if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) return body.byteLength;
	if (body instanceof URLSearchParams) return body.toString().length;
	if (body instanceof FormData) {
		let size = 0;
		for (const [, value] of body) size += typeof value === 'string' ? value.length : value.size;
		return size;
	}
	return 0;
}

/** Waits `ms`, unless one of `signals` aborts first; its listeners leave them either way. */
function pause(ms: number, signals: AbortSignal[]): Promise<void> {
	return new Promise((resolve, reject) => {
		const aborted = signals.find((signal) => signal.aborted);
		if (aborted) {
			reject(aborted.reason);
			return;
		}
		const settle = () => {
			clearTimeout(timer);
			for (const signal of signals) signal.removeEventListener('abort', onAbort);
		};
		function onAbort(this: AbortSignal) {
			settle();
			reject(this.reason);
		}
		const timer = setTimeout(() => {
			settle();
			resolve();
		}, ms);
		for (const signal of signals) signal.addEventListener('abort', onAbort);
	});
}

/**
 * A browser follows redirects without saying where to, and would take the body along to any host, with
 * E-Learning's key in it: a request that has one fails on a redirect.
 */
function direct(send: typeof fetch, url: URL, init: RequestInit): Promise<Response> {
	const redirect = hasBody(init.body) ? 'error' : 'follow';
	return network(() => send(url, { ...init, credentials: 'omit', mode: 'cors', redirect }));
}

async function relayed(
	send: typeof fetch,
	url: URL,
	init: RequestInit,
	tunneled: ReadonlyMap<string, string>,
	jar: CookieJar,
	lane?: Lane
): Promise<Response> {
	const headers = new Headers(init.headers);
	const cookie = [jar.header(url), tunneled.get('cookie')].filter(Boolean).join('; ');
	if (cookie !== '') headers.set(`${RelayHeader.tunneled}cookie`, cookie);
	for (const name of ['origin', 'user-agent', 'referer']) {
		const value = tunneled.get(name);
		if (value !== undefined) headers.set(`${RelayHeader.tunneled}${name}`, value);
	}
	if (goesOnce(init.method, url, headers)) headers.set(RelayHeader.once, randomKey());
	const response = await limited(
		url.hostname,
		() => network(() => send(relayPath(url), { ...init, headers, credentials: 'omit' })),
		lane
	);
	if (response.headers.has(RelayHeader.error)) throw await RelayError.from(response);
	HOST_BUDGETS[url.hostname]?.note(response.headers);
	jar.store(decodeSetCookies(response.headers.get(RelayHeader.setCookie)), url);

	const status = Number(response.headers.get(RelayHeader.status) ?? response.status);
	const out = new Headers();
	for (const [name, value] of response.headers) {
		if (!name.startsWith('x-relay-')) out.set(name, value);
	}
	const location = response.headers.get(RelayHeader.location);
	if (location !== null) out.set('location', location);
	const empty = location !== null || status === 204 || status === 205 || status === 304;
	return new Response(empty ? null : response.body, { status, headers: out });
}

function isRedirect(status: number): boolean {
	return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

function withUrl(response: Response, url: URL): Response {
	if (response.url === '') Object.defineProperty(response, 'url', { value: url.href });
	return response;
}

/** Tells a failed connection from a programming error: both reach callers of `fetch` as TypeError. */
async function network(run: () => Promise<Response>): Promise<Response> {
	try {
		return await run();
	} catch (error) {
		if (error instanceof TypeError) throw await networkError(error);
		throw error;
	}
}

const inFlight = new Map<string, number>();
const waiting = new Map<string, Array<() => void>>();

async function limited<T>(hostname: string, run: () => Promise<T>, lane?: Lane): Promise<T> {
	if (HOST_LIMITS[hostname] === undefined) return run();
	const host = lane === undefined ? hostname : `${hostname}#${lane.name}`;
	const limit = lane?.limit ?? HOST_LIMITS[hostname];
	while ((inFlight.get(host) ?? 0) >= limit) {
		await new Promise<void>((resolve) =>
			waiting.set(host, [...(waiting.get(host) ?? []), resolve])
		);
	}
	inFlight.set(host, (inFlight.get(host) ?? 0) + 1);
	try {
		return await run();
	} finally {
		inFlight.set(host, (inFlight.get(host) ?? 1) - 1);
		const [next, ...rest] = waiting.get(host) ?? [];
		waiting.set(host, rest);
		next?.();
	}
}

/** The requests let through and not answered yet, per host: each may still take one of the quota. */
const unanswered = new Map<string, number>();
const held = new Map<string, Array<() => void>>();

/**
 * Runs `run` once the host's quota has room for it, counting the requests already on their
 * way. With the quota used up it waits for the count to start again, instead of collecting
 * 429s; answers that cost nothing (Esse3 keeps some for a while) let the next ones through.
 */
async function admitted<T>(host: string, signal: AbortSignal, run: () => Promise<T>): Promise<T> {
	const budget = HOST_BUDGETS[host];
	if (budget === undefined) return run();
	while (budget.remaining - (unanswered.get(host) ?? 0) <= 0) {
		await new Promise<void>((resolve, reject) => {
			const resume = () => {
				clearTimeout(timer);
				signal.removeEventListener('abort', abort);
				resolve();
			};
			const abort = () => {
				clearTimeout(timer);
				reject(signal.reason);
			};
			/* Nothing is left: no answer will free a place, only the next window. */
			const timer = budget.remaining <= 0 ? setTimeout(resume, budget.resetIn) : undefined;
			if (signal.aborted) abort();
			else signal.addEventListener('abort', abort, { once: true });
			held.set(host, [...(held.get(host) ?? []), resume]);
		});
	}
	unanswered.set(host, (unanswered.get(host) ?? 0) + 1);
	try {
		return await run();
	} finally {
		unanswered.set(host, (unanswered.get(host) ?? 1) - 1);
		const resumed = held.get(host) ?? [];
		held.delete(host);
		for (const resume of resumed) resume();
	}
}
