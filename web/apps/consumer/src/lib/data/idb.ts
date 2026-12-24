/**
 * The app's IndexedDB database, with string keys throughout so a prefix (`acct/{id}/`) selects
 * everything of one account:
 * - `keys`: the vault's non-extractable CryptoKey;
 * - `vault`: encrypted records (accounts, passwords, tokens, cookie jars);
 * - `meta`: small plain values (active account, pending career picks);
 * - `cache`: the query cache's persisted entries.
 *
 * The demo build keeps a database of its own, so it never mixes with a real account's data.
 *
 * When IndexedDB refuses to open (private modes that refuse it, a full disk, a profile path past
 * Windows' 260 characters), this tab keeps the stores in memory instead: the app works and signs in
 * as usual, and only forgets it all on reload. An open that does not answer is another matter: the
 * data may well be there, held by something else, so it is never taken for none (no sign-out, nothing
 * written over it). It is tried again, and then the app says so (`StorageNotAnswering`).
 *
 * A page left after it asked for the database, but before the browser began to create it, can be kept
 * frozen in Chrome's back/forward cache with that open pending, and every later open then waits for it
 * (Chrome 135 and 159: over 30 s). So a page whose open is kept waiting says so on a channel that
 * pages listen to only while they are opening (`whileOpening`): Chrome drops a cached page that a
 * message reaches, and its open with it. Not a Web Lock: Chrome 135 never caches a page again that
 * held one, however briefly. A write waiting on such an open goes with the page, which is the lesser
 * loss: before this, the next page got no storage at all in 13 of 15 runs (the sign-in page left
 * before `upgradeneeded`, 5 runs each in Chrome 135, Chrome 159 and Edge 159, 24 December 2026).
 */
export type StoreName = 'keys' | 'vault' | 'meta' | 'cache';

const NAME = __DEMO__ ? 'mybicocca-demo' : 'mybicocca';
/**
 * Raising it shuts out the older version of the app: a browser refuses to open a database with a lower
 * number than it has. The older version can still run after the newer one has raised it: offline, it
 * opens until the newer one has all its files (page() in offline/offlineFiles.ts), and a rollback
 * brings it back. It then keeps its data in memory and finds no account, as if signed out; nothing
 * stored is lost. So keep the number while both can read a change; where they can't, first release a
 * version that copes with the higher number.
 */
const VERSION = 1;
const STORES: readonly StoreName[] = ['keys', 'vault', 'meta', 'cache'];
/** Far beyond a healthy open, which takes milliseconds; past it the open is tried once more. */
export const OPEN_TIMEOUT_MS = 4_000;

/** IndexedDB did not answer an open, twice: its data is not known to be gone, only out of reach. */
export class StorageNotAnswering extends Error {
	override name = 'StorageNotAnswering';
	constructor() {
		super('IndexedDB did not answer');
	}
}

interface Backend {
	get<T>(store: StoreName, key: string): Promise<T | undefined>;
	put(store: StoreName, key: string, value: unknown): Promise<void>;
	delete(store: StoreName, key: string): Promise<void>;
	deletePrefix(store: StoreName, prefix: string): Promise<void>;
	entries<T>(store: StoreName, prefix: string): Promise<Array<[string, T]>>;
}

let opening: Promise<Backend> | undefined;
let connection: IDBDatabase | undefined;
let inMemory = false;

function backend(): Promise<Backend> {
	if (opening) return opening;
	const attempt: Promise<Backend> = openAnswered().then(
		(db) => {
			connection = db;
			// Another tab upgrading the schema needs this one to let go; the next call opens it again.
			db.onversionchange = () => {
				db.close();
				letGo(db);
			};
			// The browser dropped it: storage cleared, a disk gone.
			db.onclose = () => letGo(db);
			return idbBackend(db);
		},
		(error: unknown) => {
			// No answer: nothing is known of the data, so nothing stands in for it; the next call asks
			// again.
			if (error instanceof StorageNotAnswering) {
				if (opening === attempt) opening = undefined;
				throw error;
			}
			inMemory = true;
			return memoryBackend();
		}
	);
	opening = attempt;
	return attempt;
}

/** Forgets a connection, so that the next call opens another. */
function letGo(db: IDBDatabase) {
	if (connection !== db) return;
	connection = undefined;
	opening = undefined;
}

/** An open, tried once more when the first does not answer in OPEN_TIMEOUT_MS; one that answered late is taken first. */
async function openAnswered(): Promise<IDBDatabase> {
	const late = adoptable;
	adoptable = undefined;
	if (late) return late;
	try {
		return await openDatabase();
	} catch (error) {
		if (!(error instanceof StorageNotAnswering)) throw error;
		return openDatabase();
	}
}

/** An open given up on that answered after all, kept for the next call rather than opened anew. */
let adoptable: IDBDatabase | undefined;

/** Keeps a late connection, unless another tab needs it closed to upgrade or the browser drops it first. */
function keepLate(db: IDBDatabase) {
	adoptable = db;
	const drop = () => {
		if (adoptable === db) adoptable = undefined;
	};
	db.onversionchange = () => {
		db.close();
		drop();
	};
	db.onclose = drop;
}

let answeredLate: () => void = () => undefined;
const lateAnswer = new Promise<void>((resolve) => (answeredLate = resolve));

/**
 * Settles once an open given up on (`StorageNotAnswering`) answers after all: the storage is there,
 * only slow, and the page that said it did not answer can start again (routes/+error.svelte).
 */
export function storageAnswered(): Promise<void> {
	return lateAnswer;
}

/**
 * How long an open waits before the page says so, and says so again. Not at once: a page just left
 * may still be finishing its own open and the writes that wait for it, which dropping it would lose.
 */
export const WAITING_MS = 500;

/**
 * Listens to the app's other pages while this one opens the database, and tells them when the open
 * is kept waiting, until the function it returns is called (this file's head). The message is not
 * read: that it arrives is what counts. No open waits for it, and a browser without channels opens
 * as it would otherwise.
 */
function whileOpening(): () => void {
	try {
		const channel = new BroadcastChannel(`mybicocca:open:${NAME}`);
		channel.onmessage = () => undefined;
		const timer = setInterval(() => channel.postMessage('waiting'), WAITING_MS);
		return () => {
			clearInterval(timer);
			channel.close();
		};
	} catch {
		return () => undefined;
	}
}

function openDatabase(): Promise<IDBDatabase> {
	return new Promise<IDBDatabase>((resolve, reject) => {
		// Some browsers throw here rather than fail the request, and some have no IndexedDB at all.
		const request = indexedDB.open(NAME, VERSION);
		const opened = whileOpening();
		let late = false;
		const timer = setTimeout(() => {
			late = true;
			reject(new StorageNotAnswering());
		}, OPEN_TIMEOUT_MS);
		// Kept as small as it can be: nothing but the empty stores.
		request.onupgradeneeded = () => {
			for (const store of STORES) {
				if (!request.result.objectStoreNames.contains(store))
					request.result.createObjectStore(store);
			}
		};
		request.onsuccess = () => {
			clearTimeout(timer);
			opened();
			if (!late) return resolve(request.result);
			// Given up on, and answered after all (a slow device: creating the database took 3 to 4 s
			// on a busy machine): kept for the next call, and whoever said it did not can go on.
			if (adoptable || connection) request.result.close();
			else keepLate(request.result);
			answeredLate();
		};
		request.onerror = () => {
			clearTimeout(timer);
			opened();
			reject(request.error ?? new Error('IndexedDB failed to open'));
		};
	});
}

function idbBackend(db: IDBDatabase): Backend {
	const run = <T>(
		store: StoreName,
		mode: IDBTransactionMode,
		operation: (objects: IDBObjectStore) => IDBRequest<T> | void
	) =>
		new Promise<T>((resolve, reject) => {
			const transaction = db.transaction(store, mode);
			const request = operation(transaction.objectStore(store));
			transaction.oncomplete = () => resolve(request?.result as T);
			transaction.onerror = () => reject(transaction.error);
			transaction.onabort = () => reject(transaction.error);
		});
	const range = (prefix: string) => IDBKeyRange.bound(prefix, `${prefix}￿`);
	return {
		get: (store, key) => run(store, 'readonly', (objects) => objects.get(key)),
		put: async (store, key, value) => {
			await run(store, 'readwrite', (objects) => objects.put(value, key));
		},
		delete: async (store, key) => {
			await run(store, 'readwrite', (objects) => objects.delete(key));
		},
		deletePrefix: async (store, prefix) => {
			await run(store, 'readwrite', (objects) => objects.delete(range(prefix)));
		},
		entries: <T>(store: StoreName, prefix: string) =>
			new Promise<Array<[string, T]>>((resolve, reject) => {
				const entries: Array<[string, T]> = [];
				const transaction = db.transaction(store, 'readonly');
				const request = transaction.objectStore(store).openCursor(range(prefix));
				request.onsuccess = () => {
					const cursor = request.result;
					if (cursor === null) return;
					entries.push([String(cursor.key), cursor.value as T]);
					cursor.continue();
				};
				transaction.oncomplete = () => resolve(entries);
				transaction.onerror = () => reject(transaction.error);
			})
	};
}

function memoryBackend(): Backend {
	const stores = new Map<StoreName, Map<string, unknown>>(
		STORES.map((store) => [store, new Map()])
	);
	const objects = (store: StoreName) => stores.get(store) ?? new Map<string, unknown>();
	const matching = (store: StoreName, prefix: string) =>
		[...objects(store).keys()].filter((key) => key.startsWith(prefix)).sort();
	return {
		get: async <T>(store: StoreName, key: string) => objects(store).get(key) as T | undefined,
		put: async (store, key, value) => {
			objects(store).set(key, value);
		},
		delete: async (store, key) => {
			objects(store).delete(key);
		},
		deletePrefix: async (store, prefix) => {
			for (const key of matching(store, prefix)) objects(store).delete(key);
		},
		entries: async <T>(store: StoreName, prefix: string) =>
			matching(store, prefix).map((key): [string, T] => [key, objects(store).get(key) as T])
	};
}

/**
 * Runs `operation`, once more on a new connection when the first one fails: another tab's upgrade or
 * the browser itself can take a connection away between any two calls, and at the start of the app
 * nothing would catch it. Each operation can be repeated without harm.
 */
async function using<T>(operation: (stores: Backend) => Promise<T>): Promise<T> {
	const used = backend();
	try {
		return await operation(await used);
	} catch (error) {
		// Not answering twice already: asking at once a third time would only wait as long again.
		if (error instanceof StorageNotAnswering) throw error;
		if (opening === used) opening = undefined;
		return operation(await backend());
	}
}

export function idbGet<T>(store: StoreName, key: string): Promise<T | undefined> {
	return using((stores) => stores.get<T>(store, key));
}

export function idbPut(store: StoreName, key: string, value: unknown): Promise<void> {
	return using((stores) => stores.put(store, key, value));
}

export function idbDelete(store: StoreName, key: string): Promise<void> {
	return using((stores) => stores.delete(store, key));
}

export function idbDeletePrefix(store: StoreName, prefix: string): Promise<void> {
	return using((stores) => stores.deletePrefix(store, prefix));
}

/** The records whose key starts with `prefix`, by key. */
export function idbEntries<T>(store: StoreName, prefix: string): Promise<Array<[string, T]>> {
	return using((stores) => stores.entries<T>(store, prefix));
}

/** Whether this tab keeps the stores in memory, IndexedDB having failed to open: they end with it. */
export async function idbVolatile(): Promise<boolean> {
	await backend();
	return inMemory;
}
