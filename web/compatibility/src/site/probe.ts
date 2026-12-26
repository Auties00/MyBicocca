// The probe's Node half: calls into the page over a WebSocket at `/__ci/probe`, with birpc, for
// browsers without WebDriver page access. The page half is in the page bundle: the top document (and
// only it) connects when `__ciSetup.probe` is true, and serves `api` (`window.__ci`) by name with
// birpc, JSON-serialized. Nothing is ever sent as source text.
//
// Documents. Each top document names itself (`?doc=<id>`, PROBE_DOC_PARAM; one id per document, the
// same on its reconnects), and every live one can be called: a sign-in tab and the opener that waits
// for it are both drivable. A call goes to the document it names, or to the newest live one, and
// fails, telling why: `unloaded` when its document goes away first (or had already), `silent` when no
// such document connects in time, `timeout` when it is connected but does not answer in time.
// - A socket closed as a page closes it when it leaves (1000, 1001), or one without a document id,
//   means the document went away: its waiting calls fail as `unloaded`, and its id is refused if it
//   comes back.
// - A socket that drops otherwise (1006…) keeps its document for `grace` (15 s; the page tries three
//   times in about 6 s); calls to it wait for it, within their own time. Past that it is gone.
// - A new socket from a live document's id is that document again: same `generation`. Calls it had
//   waiting are not failed as `unloaded`, and not sent again either (the page may have run one already,
//   and a check never runs twice): their answer went with the old socket, so they end as `timeout`.
// - A socket from a new id is a new document: `generation` moves on; the others stay live. A
//   navigation in a tab is its document leaving (1001) and a new one connecting.
import { createBirpc, type BirpcReturn } from 'birpc';
import type { WSContext, WSEvents } from 'hono/ws';
import type { PageApi } from '../page/index.ts';
import { ProbeError, type Probe } from './contract.ts';

const TIMEOUT = 30_000;
/** Close codes of a socket the page closed because it is leaving. */
const LEAVING = new Set([1000, 1001]);
/** How many ids of documents that left are remembered, to refuse their late reconnects. */
const REMEMBERED = 100;
/** How long a document whose socket dropped may take to come back. */
const GRACE = 15_000;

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

/** One document: its sockets (the current one last), from its first connection until it leaves. */
class Document {
	readonly id: string;
	readonly generation: number;
	readonly connectedAt = Date.now();
	/** Whether the page named it, and so may reconnect under its id. */
	readonly named: boolean;
	/** The address it gave when it connected. */
	url = '';
	connection!: Connection;
	readonly sockets = new Set<Connection>();
	gone = false;
	grace?: ReturnType<typeof setTimeout>;

	constructor(id: string, generation: number, named: boolean) {
		this.id = id;
		this.generation = generation;
		this.named = named;
	}

	/** It can be asked something now. */
	get live() {
		return !this.gone && !this.connection.over;
	}
}

export class ProbeServer implements Probe {
	readonly #documents = new Map<string, Document>();
	/** Ids of documents that left. */
	readonly #left = new Set<string>();
	readonly #waiters = new Set<() => void>();
	readonly #grace: number;
	#generation = 0;
	#unnamed = 0;
	#closed = false;

	constructor({ grace = GRACE }: { grace?: number } = {}) {
		this.#grace = grace;
	}

	get generation() {
		return this.#generation;
	}

	get newest() {
		return this.#newest()?.id;
	}

	documents() {
		return [...this.#documents.values()]
			.sort((a, b) => a.generation - b.generation)
			.map(({ id, url, connectedAt }) => ({ id, url, connectedAt }));
	}

	/** The newest document that has not left (its socket may be down for a moment). */
	#newest() {
		let newest: Document | undefined;
		for (const document of this.#documents.values())
			if (!newest || document.generation > newest.generation) newest = document;
		return newest;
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

	#wake() {
		for (const wake of [...this.#waiters]) wake();
	}

	#connect(socket: WSContext, named: string | undefined) {
		const id = named ?? `unnamed-${++this.#unnamed}`;
		// A document that left, coming back late: it is not there any more.
		if (this.#left.has(id)) {
			socket.close(4001, 'This document has left');
			return undefined;
		}
		let document = this.#documents.get(id);
		if (document) {
			clearTimeout(document.grace);
			document.connection.drop();
		} else {
			document = new Document(id, ++this.#generation, named !== undefined);
			this.#documents.set(id, document);
		}
		const connection = new Connection(document.generation, socket, id);
		document.connection = connection;
		document.sockets.add(connection);
		// The address it is at, for `documents()`; a page without `url` just leaves it empty.
		const known = document;
		connection.rpc
			.$call('url')
			.then((url) => {
				if (typeof url === 'string') known.url = url;
			})
			.catch(() => {});
		this.#wake();
		return connection;
	}

	#disconnect(connection: Connection | undefined, code: number) {
		const document =
			connection?.doc === undefined ? undefined : this.#documents.get(connection.doc);
		if (!connection || !document || document.gone) return;
		// An older socket of a document that came back: the document stays.
		if (document.connection !== connection) return connection.drop();
		if (document.named && !LEAVING.has(code)) {
			connection.drop();
			document.grace = setTimeout(() => this.#leave(document), this.#grace);
			document.grace.unref?.();
			this.#wake();
			return;
		}
		this.#leave(document);
	}

	/** The document went away: its waiting calls fail as `unloaded`, and its id is not taken back. */
	#leave(document: Document) {
		if (document.gone) return;
		document.gone = true;
		clearTimeout(document.grace);
		for (const connection of document.sockets) connection.leave();
		this.#documents.delete(document.id);
		this.#left.add(document.id);
		if (this.#left.size > REMEMBERED) this.#left.delete(this.#left.values().next().value as string);
		this.#wake();
	}

	/**
	 * What `choose` picks now, or once it picks something, by `deadline`: a connection, `gone` (the
	 * document asked for left), or undefined (nothing in time).
	 */
	#wait(choose: () => Connection | 'gone' | undefined, deadline: number) {
		if (this.#closed) return Promise.resolve(undefined);
		const now = choose();
		if (now) return Promise.resolve(now);
		return new Promise<Connection | 'gone' | undefined>((resolve) => {
			const done = (found: Connection | 'gone' | undefined) => {
				clearTimeout(timer);
				this.#waiters.delete(wake);
				resolve(found);
			};
			const wake = () => {
				if (this.#closed) return done(undefined);
				const found = choose();
				if (found) done(found);
			};
			const timer = setTimeout(() => done(undefined), Math.max(0, deadline - Date.now()));
			this.#waiters.add(wake);
		});
	}

	async call<K extends keyof PageApi>(
		name: K,
		args: Parameters<PageApi[K]>,
		timeout = TIMEOUT,
		doc?: string
	): Promise<Answer<K>> {
		const deadline = Date.now() + timeout;
		const found = await this.#wait(() => {
			if (doc !== undefined) {
				if (this.#left.has(doc)) return 'gone';
				const document = this.#documents.get(doc);
				return document?.live ? document.connection : undefined;
			}
			const newest = this.#newest();
			return newest?.live ? newest.connection : undefined;
		}, deadline);
		if (found === 'gone')
			throw new ProbeError(
				`The document ${doc} has left: it cannot answer ${String(name)}`,
				'unloaded'
			);
		if (!found)
			throw new ProbeError(
				`No page${doc ? ` ${doc}` : ''} connected to answer ${String(name)} in ${timeout} ms`,
				'silent'
			);
		const connection = found;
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

	/**
	 * Waits for a document newer than generation `after` to connect. Only a newer one counts: once a
	 * newer document has left (a sign-in tab that closed), the newest still live is older than the
	 * generation counter, and taking "not `after`" for new resolved every wait at once. A caller looping
	 * on it then spun on microtasks for its whole timeout and starved the event loop, and with it this
	 * site in the same process: the tab's next page waited 60 s for its own request to be read (the
	 * Firefox onboarding after the sign-in flow, "The tab does not leave for the blank page").
	 */
	async next(after: number, timeout = TIMEOUT): Promise<void> {
		const found = await this.#wait(() => {
			const newest = this.#newest();
			return newest?.live && newest.generation > after ? newest.connection : undefined;
		}, Date.now() + timeout);
		if (!found)
			throw new ProbeError(
				`No document after generation ${after} connected in ${timeout} ms`,
				'silent'
			);
	}

	/** Ends every document; waiting calls fail as `unloaded`, waiting `next`s as `silent`. */
	close() {
		this.#closed = true;
		for (const document of this.#documents.values()) {
			document.gone = true;
			clearTimeout(document.grace);
			for (const connection of document.sockets) connection.terminate();
		}
		this.#documents.clear();
		this.#wake();
	}
}
