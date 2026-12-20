// The probe's page half: for browsers without WebDriver page access (Samsung Internet and Firefox on
// Android), the top document connects to the site's WebSocket and serves `api` over birpc. Only the
// functions of `api` itself can be called; nothing is evaluated. The site's half is src/site.
import { createBirpc } from 'birpc';
import { message } from './dom.ts';
import { PROBE_DOC_PARAM, PROBE_PATH } from './options.ts';

/** The pause before each reconnect of one document id: three in all, then no more. */
const BACKOFF = [500, 1500, 4000];
/** The close code the site sends when it refuses a document id (an old one, after a restore). */
const REFUSED = 4001;

/**
 * Thrown errors cross as `{name, message, stack}`: JSON gives an Error no fields of its own. A result
 * JSON cannot hold (a cycle, a BigInt) throws here, and birpc then answers with that error instead.
 */
const serialize = (data: unknown) =>
	JSON.stringify(data, (_key, value: unknown) =>
		value instanceof Error ? { name: value.name, message: value.message, stack: value.stack } : value
	);

/** birpc ignores a reply to no call of its own: what an unusable message becomes. */
const IGNORED = { t: 's', i: '' };

const noteProbe = (what: string) =>
	window.__ciTrace?.push(`${Math.round(performance.now())} ms probe: ${what}`);

/**
 * A message birpc can take: a call (`{t: 'q', m: string, a: array}`) or a reply (`{t: 's', i:
 * string}`). Anything else (not JSON, `null`, a number, another shape) is noted and dropped, so that
 * nothing throws inside birpc.
 */
function deserialize(data: unknown): unknown {
	let parsed: unknown;
	try {
		parsed = JSON.parse(String(data));
	} catch (error) {
		noteProbe('unreadable message, ' + message(error));
		return IGNORED;
	}
	const one = parsed as { t?: unknown; m?: unknown; a?: unknown; i?: unknown } | null;
	const call = !!one && typeof one === 'object' && one.t === 'q' && typeof one.m === 'string' && Array.isArray(one.a);
	const reply = !!one && typeof one === 'object' && one.t === 's' && typeof one.i === 'string';
	if (call || reply) return parsed;
	noteProbe('message of no known shape dropped');
	return IGNORED;
}

/** A random id for a document (crypto.randomUUID is newer than Chrome 91). */
const newId = () =>
	[...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

/**
 * Connects when the server asked for the probe, from the top document only, with this document's id
 * on every connection (PROBE_DOC_PARAM), so the site tells a reconnect from a new document.
 * - A socket that drops while the document stays is opened again after a pause, at most three times
 *   per id, whether or not the connections in between were accepted.
 * - One the site refuses (close code 4001) is never opened again.
 * - A page restored from the back-forward cache is a new document to the site: a new id, a fresh count.
 */
export function startProbe<Api extends object>(api: Api) {
	if (!window.__ciSetup?.probe || window !== window.top) return;
	let doc = newId();
	let reconnects = 0;
	let stopped = false;
	let leaving = false;
	let socket: WebSocket | undefined;
	let rpc: { $close(error?: Error): void } | undefined;
	let retry: ReturnType<typeof setTimeout> | undefined;
	const connect = () => {
		clearTimeout(retry);
		rpc?.$close();
		const old = socket;
		socket = undefined;
		old?.close();
		const ws = new WebSocket('ws://' + location.host + PROBE_PATH + '?' + PROBE_DOC_PARAM + '=' + doc);
		socket = ws;
		ws.addEventListener('close', (event) => {
			if (socket !== ws || leaving || stopped) return;
			if (event.code === REFUSED) {
				stopped = true;
				noteProbe('refused by the site (4001): not reconnecting');
				return;
			}
			if (reconnects >= BACKOFF.length) {
				noteProbe('dropped ' + (reconnects + 1) + ' times: not reconnecting');
				return;
			}
			retry = setTimeout(connect, BACKOFF[reconnects++]);
		});
		rpc = createBirpc<Record<string, never>, Api, false>(api, {
			post: (data: string) => {
				// A reply to a socket already closed has no one to reach.
				if (ws.readyState === WebSocket.OPEN) ws.send(data);
			},
			on: (fn) => ws.addEventListener('message', (event) => fn(event.data)),
			serialize,
			deserialize,
			bind: 'functions',
			proxify: false,
			timeout: -1,
			// Only api's own functions: no inherited name (`constructor`, `__proto__`) is callable.
			resolver: (name, resolved) =>
				Object.prototype.hasOwnProperty.call(api, name) ? (resolved as (...args: unknown[]) => unknown) : undefined,
			// A reply that could not be written is answered with its error; nothing is left unhandled,
			// which the setup would report as the app's own rejection.
			onGeneralError: () => true
		});
	};
	connect();
	addEventListener('pagehide', () => (leaving = true));
	addEventListener('pageshow', (event) => {
		leaving = false;
		if (!event.persisted) return;
		doc = newId();
		reconnects = 0;
		stopped = false;
		connect();
	});
}
