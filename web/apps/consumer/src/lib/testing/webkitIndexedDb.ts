/*
 * IndexedDB for tests as WebKit up to about iOS 18.1 runs it, shared by several pages: one transaction
 * of the database at a time, in the order they were made, reads included. A page put aside (its
 * back/forward cache) hears nothing, so a transaction of its that was not told to end stays the one
 * running and keeps every other waiting. `pages()` makes the pages: one is in view at a time, and the
 * globals are its own. A page's code is what a test imports after `vi.resetModules()` while in view.
 */
import { vi } from 'vitest';

type Records = Map<string, unknown>;

interface Transaction {
	page: Page;
	store: string;
	requests: (() => void)[];
	mode: string;
	committed: boolean;
	oncomplete: (() => void) | null;
	onabort: (() => void) | null;
	onerror: (() => void) | null;
	error: DOMException | null;
	objectStore(): unknown;
	commit(): void;
	abort(): void;
}

export interface Page {
	aside: boolean;
	window: EventTarget;
	document: EventTarget;
	/** What the browser would tell it if it were not aside. */
	untold: (() => void)[];
	opens: number;
	/** Connections it closed. */
	closed: number;
}

export function webkitDatabase() {
	const stores: Record<string, Records> = {
		keys: new Map(),
		vault: new Map(),
		meta: new Map(),
		cache: new Map()
	};
	const queue: Transaction[] = [];
	/** While set, the storage answers nobody. */
	let silent = false;
	let writesHeld = false;
	let commitsFail = false;
	let pumping = false;

	const tell = (page: Page, event: () => void) => {
		if (page.aside) page.untold.push(event);
		else event();
	};
	const pump = () => {
		if (pumping) return;
		pumping = true;
		setTimeout(() => {
			pumping = false;
			const [first] = queue;
			if (!first || silent || (writesHeld && first.mode === 'readwrite')) return;
			// An answer the page hears of may ask for more.
			while (first.requests.length) for (const request of first.requests.splice(0)) request();
			// It ends with its requests only when told to, or once its page has heard of them.
			if (!first.committed && first.page.aside) return;
			queue.shift();
			tell(first.page, () => first.oncomplete?.());
			pump();
		}, 1);
	};

	const connect = (page: Page) => {
		let closed = false;
		return {
			objectStoreNames: { contains: () => true },
			createObjectStore: () => undefined,
			onversionchange: null,
			onclose: null,
			close() {
				if (!closed) page.closed++;
				closed = true;
			},
			transaction(store: string, mode: string) {
				if (closed) throw new DOMException('The connection is closing', 'InvalidStateError');
				const records = stores[store];
				const matching = (range: { from: string; to: string }) =>
					[...records.keys()].filter((key) => key >= range.from && key <= range.to).sort();
				const ask = <T>(run: () => T) => {
					const request: { result?: T; onsuccess?: () => void } = {};
					transaction.requests.push(() => {
						request.result = run();
						if (request.onsuccess) tell(page, request.onsuccess);
					});
					return request;
				};
				const transaction: Transaction = {
					page,
					store,
					mode,
					requests: [],
					committed: false,
					oncomplete: null,
					onabort: null,
					onerror: null,
					error: null,
					objectStore: () => ({
						transaction,
						get: (key: string) => ask(() => records.get(key)),
						getKey: (key: string) => ask(() => (records.has(key) ? key : undefined)),
						getAllKeys: (range: { from: string; to: string }) => ask(() => matching(range)),
						getAll: (range: { from: string; to: string }) =>
							ask(() => matching(range).map((key) => records.get(key))),
						put: (value: unknown, key: string) => {
							if (mode === 'readonly') throw new DOMException('read only', 'ReadOnlyError');
							return ask(() => void records.set(key, value));
						},
						delete: (at: string | { from: string; to: string }) =>
							ask(() => {
								for (const key of typeof at === 'string' ? [at] : matching(at)) records.delete(key);
							})
					}),
					commit() {
						transaction.committed = true;
						if (commitsFail) throw new DOMException('Not active', 'InvalidStateError');
					},
					abort() {
						const at = queue.indexOf(transaction);
						// As WebKit does for one told to end.
						if (at < 0 || transaction.committed)
							throw new DOMException('Finished or finishing', 'InvalidStateError');
						queue.splice(at, 1);
						setTimeout(() => tell(page, () => transaction.onabort?.()), 0);
						pump();
					}
				};
				queue.push(transaction);
				pump();
				return transaction;
			}
		};
	};

	return {
		stores,
		/** The transactions not ended. */
		get unfinished() {
			return queue.length;
		},
		setSilent(on: boolean) {
			silent = on;
			pump();
		},
		/** While on, a write waits and keeps what comes after it waiting; the reads before it answer. */
		holdWrites(on: boolean) {
			writesHeld = on;
			pump();
		},
		/** While on, telling a write to end throws, though it is made. */
		failCommits(on: boolean) {
			commitsFail = on;
		},
		/** The browser ends the page's transactions without making them (WebKit from about iOS 26.5). */
		drop(page: Page) {
			for (const transaction of queue.filter((item) => item.page === page)) {
				queue.splice(queue.indexOf(transaction), 1);
				transaction.error = new DOMException('Aborted by the browser', 'AbortError');
				tell(page, () => transaction.onabort?.());
			}
			pump();
		},
		open(page: Page) {
			page.opens++;
			const request = {
				result: connect(page),
				onsuccess: null as (() => void) | null,
				onerror: null,
				onupgradeneeded: null
			};
			setTimeout(() => tell(page, () => request.onsuccess?.()), 1);
			return request;
		},
		pump
	};
}

/** The pages of one browser over `database`. */
export function pages(database: ReturnType<typeof webkitDatabase>) {
	const view = (page: Page) => {
		vi.stubGlobal('window', page.window);
		vi.stubGlobal('document', page.document);
		vi.stubGlobal('indexedDB', { open: () => database.open(page) });
		vi.stubGlobal('IDBKeyRange', { bound: (from: string, to: string) => ({ from, to }) });
	};
	const event = (type: string) => Object.assign(new Event(type), { persisted: true });
	return {
		/** A new page in view; import its modules now. */
		start(): Page {
			vi.resetModules();
			const page: Page = {
				aside: false,
				window: new EventTarget(),
				document: new EventTarget(),
				untold: [],
				opens: 0,
				closed: 0
			};
			view(page);
			return page;
		},
		/** The page is left and kept by the browser; `hearing`, it runs on a moment, as in Chrome. */
		leave(page: Page, { hearing = false } = {}) {
			page.window.dispatchEvent(event('pagehide'));
			page.aside = !hearing;
		},
		/** The browser shows it again, as it was. */
		back(page: Page) {
			view(page);
			page.aside = false;
			page.window.dispatchEvent(event('pageshow'));
			for (const told of page.untold.splice(0)) told();
			database.pump();
		}
	};
}
