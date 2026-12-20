// The probe's Node half: calls into the page over a WebSocket at `/__ci/probe`, with birpc, for
// browsers without WebDriver page access. The page half is in the page bundle: the top document (and
// only it) connects when `__ciSetup.probe` is true, and serves `api` (`window.__ci`) by name with
// birpc, JSON-serialized. Nothing is ever sent as source text.
//
// The newest document is the current one. A call goes to it and fails, telling why: `unloaded` when
// its document goes away first, `silent` when no document connects in time, `timeout` when one is
// connected but does not answer in time.
//
// Documents and sockets. The page names its document (`?doc=<id>`, PROBE_DOC_PARAM) and opens its
// socket again when it drops while the document stays. So:
// - a socket closed as a page closes it when it leaves (1000, 1001), or one without a document id,
//   means the document went away: its waiting calls fail as `unloaded`;
// - a socket that drops otherwise (1006…) leaves the document current while it may come back; calls
//   wait for it, within their own time;
// - a new socket from the current document's id is that document again: same `generation`, and the
//   calls it had waiting are not failed as `unloaded`. They are not sent again either (the page may
//   have run one already, and a check never runs twice): their answer went with the old socket, so they
//   end as `timeout`;
// - a socket from another id is a new document: `generation` moves on, and calls still waiting on the
//   one before fail as `unloaded`. An id that was replaced so is not taken back.
import { createBirpc, type BirpcReturn } from 'birpc';
import type { WSContext, WSEvents } from 'hono/ws';
import type { PageApi } from '../page/index.ts';
import { ProbeError, type Probe } from './contract.ts';

const TIMEOUT = 30_000;
/** Close codes of a socket the page closed because it is leaving. */
const LEAVING = new Set([1000, 1001]);
/** How many replaced document ids are remembered, to refuse their late reconnects. */
const REMEMBERED = 100;

type Answer<K extends keyof PageApi> = Awaited<ReturnType<PageApi[K]>>;

/** One socket of a document, from its open to its close. */
class Connection {
	readonly generation: number;
	/** The document's id, when the page sent one. */
	readonly doc: string | undefined;
	readonly socket: WSContext;
	readonly rpc: BirpcReturn<PageApi, Record<string, never>, false>;
	/** Resolves when this socket's document went away: its waiting calls are `unloaded`. */
	readonly gone: Promise<void>;
	#end!: () => void;
	#listener?: (data: unknown) => unknown;
	#over = false;
	#left = false;

	constructor(generation: number, socket: WSContext, doc?: string) {
		this.generation = generation;
		this.doc = doc;
		this.socket = socket;
		this.gone = new Promise((resolve) => (this.#end = resolve));
		this.rpc = createBirpc<PageApi, Record<string, never>, false>(
			{},
			{
				// Never throws: a call on a socket that just closed is settled by `gone` instead.
				post: (data: string) => {
					if (!this.#over && socket.readyState === 1) socket.send(data);
				},
				on: (listener) => {
					this.#listener = listener;
				},
				serialize: (message) => JSON.stringify(message),
				// Anything that is not JSON is read as an answer to no call, and so ignored.
				deserialize: (data) => {
					try {
						return JSON.parse(String(data));
					} catch {
						return {};
					}
				},
				// Each call has its own deadline below; birpc's single one would cut the width sweep short.
				timeout: -1,
				proxify: false
			}
		);
	}

	/** Nothing more can be sent on this socket. */
	get over() {
		return this.#over;
	}

	/** Its document went away. */
	get left() {
		return this.#left;
	}

	receive(data: unknown) {
		if (this.#over) return;
		// birpc answers the page's own calls asynchronously; nothing it does may become unhandled here.
		Promise.resolve(this.#listener?.(data)).catch(() => {});
	}

	/** The socket dropped, or the same document reconnected: waiting calls run out their time. */
	drop() {
		this.#over = true;
	}

	/** The document unloaded, or a newer one took its place. Calls still waiting fail as `unloaded`. */
	leave() {
		if (this.#left) return;
		this.#over = true;
		this.#left = true;
		this.#end();
		this.rpc.$close();
	}

	/** Cuts the socket at once: closing the site must not wait for a page to say goodbye. */
	terminate() {
		this.leave();
		const raw = this.socket.raw as { terminate?: () => void } | undefined;
		if (raw?.terminate) raw.terminate();
		else this.socket.close(1001, 'Site closed');
	}
}

/** The error a page function threw, as the page serialized it, made into an Error here. */
function pageError(name: string, raw: unknown) {
	const {
		name: kind,
		message,
		stack
	} = (typeof raw === 'object' && raw !== null ? raw : {}) as {
		name?: unknown;
		message?: unknown;
		stack?: unknown;
	};
	const error = new Error(
		`window.__ci.${name} threw in the page: ` +
			(typeof message === 'string' && message ? message : (JSON.stringify(raw) ?? String(raw)))
	);
	if (typeof kind === 'string' && kind) error.name = kind;
	if (typeof stack === 'string') error.cause = { stack };
	return error;
}

export class ProbeServer implements Probe {
	#current?: Connection;
	#generation = 0;
	readonly #connections = new Set<Connection>();
	readonly #waiters = new Set<() => void>();
	/** Ids of documents a newer one replaced. */
	readonly #replaced = new Set<string>();
	#closed = false;

	get generation() {
		return this.#generation;
	}

	/**
	 * The WebSocket's events, for hono's `upgradeWebSocket`: one connection per socket. `doc` is the
	 * document's id from the address (PROBE_DOC_PARAM), when the page sent one.
	 */
	events(doc?: string): WSEvents {
		const id = doc && /^[\w-]{1,128}$/.test(doc) ? doc : undefined;
		let connection: Connection | undefined;
		return {
			onOpen: (_event, socket) => {
				if (this.#closed) return socket.close(1001, 'Site closed');
				connection = this.#connect(socket, id);
			},
			onMessage: (event) => connection?.receive(event.data),
			onClose: (event) => this.#disconnect(connection, event.code),
			onError: () => this.#disconnect(connection, 1006)
		};
	}

	#connect(socket: WSContext, doc: string | undefined) {
		// A document a newer one replaced, coming back late: not the page any more.
		if (doc && this.#replaced.has(doc)) {
			socket.close(4001, 'A newer document replaced this one');
			return undefined;
		}
		const previous = this.#current;
		const again = doc !== undefined && previous?.doc === doc && !previous.left;
		const connection = new Connection(
			again ? previous.generation : ++this.#generation,
			socket,
			doc
		);
		if (again) previous.drop();
		else {
			// A new document is the page: every socket of the ones before (open, or dropped and waiting
			// to come back) is no longer asked anything.
			for (const older of this.#connections) older.leave();
			this.#connections.clear();
			if (previous?.doc) {
				this.#replaced.add(previous.doc);
				if (this.#replaced.size > REMEMBERED)
					this.#replaced.delete(this.#replaced.values().next().value as string);
			}
		}
		this.#connections.add(connection);
		this.#current = connection;
		for (const wake of [...this.#waiters]) wake();
		return connection;
	}

	#disconnect(connection: Connection | undefined, code: number) {
		if (!connection || connection.left) return;
		// An older socket of the current document, closing after its reconnect: the document stays.
		if (connection !== this.#current) {
			if (connection.generation === this.#current?.generation) connection.drop();
			else {
				connection.leave();
				this.#connections.delete(connection);
			}
			return;
		}
		// A document that may come back stays the current one, and calls wait for it.
		if (connection.doc && !LEAVING.has(code)) return connection.drop();
		connection.leave();
		this.#connections.delete(connection);
		this.#current = undefined;
	}

	/** The current document, or the first to connect that `accept`s, by `deadline`; else undefined. */
	#wait(accept: (c: Connection) => boolean, deadline: number) {
		// After close nothing can connect: no point waiting.
		if (this.#closed) return Promise.resolve(undefined);
		const now = this.#current;
		if (now && !now.over && accept(now)) return Promise.resolve(now);
		return new Promise<Connection | undefined>((resolve) => {
			const done = (connection: Connection | undefined) => {
				clearTimeout(timer);
				this.#waiters.delete(wake);
				resolve(connection);
			};
			const wake = () => {
				const c = this.#current;
				if (this.#closed) done(undefined);
				else if (c && !c.over && accept(c)) done(c);
			};
			const timer = setTimeout(() => done(undefined), Math.max(0, deadline - Date.now()));
			this.#waiters.add(wake);
		});
	}

	async call<K extends keyof PageApi>(
		name: K,
		args: Parameters<PageApi[K]>,
		timeout = TIMEOUT
	): Promise<Answer<K>> {
		const deadline = Date.now() + timeout;
		const connection = await this.#wait(() => true, deadline);
		if (!connection)
			throw new ProbeError(
				`No page connected to answer ${String(name)} in ${timeout} ms`,
				'silent'
			);
		const asked = (connection.rpc.$call as (method: K, ...rest: unknown[]) => Promise<Answer<K>>)(
			name,
			...args
		);
		// Settled by the race below, or after it was lost: never left unhandled.
		asked.catch(() => {});
		let timer: ReturnType<typeof setTimeout> | undefined;
		type Outcome = { value: Answer<K> } | { error: unknown } | 'unloaded' | 'timeout';
		const outcome = await Promise.race<Outcome>([
			asked.then(
				(value) => ({ value }),
				(error: unknown) => ({ error })
			),
			connection.gone.then(() => 'unloaded' as const),
			new Promise<'timeout'>((resolve) => {
				timer = setTimeout(() => resolve('timeout'), Math.max(0, deadline - Date.now()));
			})
		]).finally(() => clearTimeout(timer));
		if (
			outcome === 'unloaded' ||
			(typeof outcome === 'object' && 'error' in outcome && connection.left)
		)
			throw new ProbeError(`The page unloaded before ${String(name)} answered`, 'unloaded');
		if (outcome === 'timeout')
			throw new ProbeError(`The page did not answer ${String(name)} in ${timeout} ms`, 'timeout');
		if ('error' in outcome) throw pageError(String(name), outcome.error);
		return outcome.value;
	}

	async next(after: number, timeout = TIMEOUT): Promise<void> {
		const connection = await this.#wait((c) => c.generation !== after, Date.now() + timeout);
		if (!connection)
			throw new ProbeError(
				`No document after generation ${after} connected in ${timeout} ms`,
				'silent'
			);
	}

	/** Ends every connection; waiting calls fail as `unloaded`, waiting `next`s as `silent`. */
	close() {
		this.#closed = true;
		for (const connection of this.#connections) connection.terminate();
		this.#connections.clear();
		this.#current = undefined;
		for (const wake of [...this.#waiters]) wake();
	}
}
