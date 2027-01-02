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
 * A transaction may get no answer either. WebKit up to about iOS 18.1 runs one transaction of a
 * database at a time, reads included, and a page left with one unfinished can keep it in the
 * back/forward cache: the database opens, and nothing on it ever answers, until Safari is started
 * again (iPad 15.5, the page left 40 to 160 ms after its start: 14 of 20 of the next ones). So a page
 * that is left ends its reads and closes the database (0 of 20; closing alone, 18 of 20), and makes
 * them again on a new connection if it is shown again. Each write makes all its requests at once and is
 * told to end with them (`commit`), needing no more of the page. Not the reads: one told to end can't be
 * ended by the page any more. And none is waited for longer than an open is.
 *
 * A write given up on may still be made later: it is unknown, neither made nor lost. It is never
 * repeated here, where it could land on something newer (another page's write, a sign-out); whoever
 * can tell does so by what is stored by then (storedRecord.ts), and the others read again once the
 * storage answers (`storageAnswered`): what the page shows follows what is stored.
 *
 * A page left after it asked for the database, but before the browser began to create it, can be kept
 * frozen in Chrome's back/forward cache with that open pending, and every later open then waits for it
 * (Chrome 135 and 159: over 30 s). So a page whose open is kept waiting says so on a channel that
 * pages listen to only while they are opening (`whileOpening`): Chrome drops a cached page that a
 * message reaches, and its open with it. Not a Web Lock: Chrome 135 never caches a page again that
 * held one, however briefly. A write waiting on such an open goes with the page, which is the lesser
 * loss: before this, the next page got no storage at all in 13 of 15 runs (the sign-in page left
 * before `upgradeneeded`, 5 runs each in Chrome 135, Chrome 159 and Edge 159, 24 December 2026).
 *
 * A document that starts hidden (a link opened in a background tab, the E-Learning sign-in's tab opening
 * the app behind the one in front) makes no read or write until it is first shown (`unseen`). Chrome on
 * Android stops such a tab within moments, and a transaction it began then stays open for as long as the
 * tab stays stopped: every other tab's write to the same store waits for it, a sign-out included (CI run
 * 51863090919: a second tab of the app stopped 162 ms after its start, after which no write to `meta` or
 * `vault` answered in any tab; desktop Chrome does the same with a frozen tab: 6 s and no answer). Not the
 * sign-in's own page, which seals the tokens wherever it is.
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
/**
 * Far beyond a healthy open or transaction, which take milliseconds; past it an open is tried once
 * more, and a transaction is given up on.
 */
export const OPEN_TIMEOUT_MS = 4_000;
/** The longest the app's start waits for the storage in all (`limitStart`). */
export const START_TIMEOUT_MS = 8_000;
/** What a wait is given at least: at the end of the start's time, and after the device slept. */
const LAST_WAIT_MS = 500;

/**
 * IndexedDB did not answer, an open twice or a transaction: its data is not known to be gone, only out
 * of reach, and a write not known to be made or not.
 */
export class StorageNotAnswering extends Error {
	override name = 'StorageNotAnswering';
	constructor() {
		super('IndexedDB did not answer');
	}
}

/** The page was left with this unfinished: a read is made again once it is shown (`reading`). */
class PutAside extends Error {}

interface Backend {
	get<T>(store: StoreName, key: string): Promise<T | undefined>;
	put(store: StoreName, key: string, value: unknown): Promise<void>;
	/** Writes over the record at `key`, looked for in the same transaction: whether there was one. */
	replace(store: StoreName, key: string, value: unknown): Promise<boolean>;
	delete(store: StoreName, key: string): Promise<void>;
	deletePrefix(store: StoreName, prefix: string): Promise<void>;
	entries<T>(store: StoreName, prefix: string): Promise<Array<[string, T]>>;
	keys(store: StoreName, prefix: string): Promise<string[]>;
}

/** The time the start has spent waiting for the storage, waits at the same time counted once. */
interface StartWait {
	spent: number;
	waits: number;
	since: number;
}
let start: StartWait | undefined;

/**
 * Holds every wait for the storage from here until the function given back is called to
 * START_TIMEOUT_MS in all: each has its own limit, and one after the other they would add up.
 */
export function limitStart(): () => void {
	const own: StartWait = { spent: 0, waits: 0, since: 0 };
	start = own;
	return () => {
		if (start === own) start = undefined;
	};
}

/** The waits to end when the page is left. */
const waiting = new Set<() => void>();

/**
 * Waits for one answer of IndexedDB, and calls `giveUp` with why when none comes in time; also when the
 * page is left, with `leaves`. The function given back says that it came, and whether in time.
 */
function awaitAnswer(giveUp: (reason: Error) => void, leaves: boolean): () => boolean {
	const within = start;
	let limit = OPEN_TIMEOUT_MS;
	if (within) {
		if (within.waits++ === 0) within.since = Date.now();
		const remains = START_TIMEOUT_MS - within.spent - (Date.now() - within.since);
		limit = Math.max(LAST_WAIT_MS, Math.min(limit, remains));
	}
	const left = () => {
		late = true;
		clearTimeout(timer);
		ended();
		giveUp(new PutAside());
	};
	const ended = () => {
		waiting.delete(left);
		if (within && --within.waits === 0) within.spent += Date.now() - within.since;
	};
	let late = false;
	let timer: ReturnType<typeof setTimeout>;
	const wait = (ms: number) => {
		const due = Date.now() + ms;
		timer = setTimeout(() => {
			// The device or the browser slept over it: the answer may be here, behind this timer.
			if (Date.now() - due > LAST_WAIT_MS) return wait(LAST_WAIT_MS);
			late = true;
			ended();
			expectLate();
			giveUp(new StorageNotAnswering());
		}, ms);
	};
	wait(limit);
	if (leaves) waiting.add(left);
	return () => {
		if (late) return false;
		clearTimeout(timer);
		ended();
		return true;
	};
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
			if (error instanceof StorageNotAnswering || error instanceof PutAside) {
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

/** Closes the connection of `used`, on which something failed: the next call opens another. */
function renew(used: Promise<Backend>) {
	if (opening !== used) return;
	connection?.close();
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
let lateAnswer = new Promise<void>((resolve) => (answeredLate = resolve));
let hadLateAnswer = false;

/** Something was given up on: the next late answer is news again. */
function expectLate() {
	if (!hadLateAnswer) return;
	hadLateAnswer = false;
	lateAnswer = new Promise<void>((resolve) => (answeredLate = resolve));
}

function gotLateAnswer() {
	hadLateAnswer = true;
	answeredLate();
}

/** A connection that came late is kept for the next call, and whoever said that none came can go on. */
function gotLate(db: IDBDatabase) {
	// This tab went on in memory meanwhile: read again there, the data would be taken for none.
	if (inMemory) return db.close();
	if (adoptable || connection || shown) db.close();
	else keepLate(db);
	gotLateAnswer();
}

/**
 * Settles once something given up on (`StorageNotAnswering`) answers after all: the storage is there,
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
		const answered = awaitAnswer(reject, true);
		// Kept as small as it can be: nothing but the empty stores.
		request.onupgradeneeded = () => {
			for (const store of STORES) {
				if (!request.result.objectStoreNames.contains(store))
					request.result.createObjectStore(store);
			}
		};
		request.onsuccess = () => {
			opened();
			if (answered()) return resolve(request.result);
			// Given up on, and answered after all (a slow device: creating the database took 3 to 4 s
			// on a busy machine).
			gotLate(request.result);
		};
		request.onerror = () => {
			opened();
			if (answered()) return reject(request.error ?? new Error('IndexedDB failed to open'));
			// Given up on, and failed after all. Whoever waits is told only once another open works: asking
			// again on one that fails, they would take the data for none.
			if (!shown) openDatabase().then(gotLate, () => undefined);
		};
	});
}

function idbBackend(db: IDBDatabase): Backend {
	/**
	 * One transaction: `ask` makes every request of it, and gives back how to read their answers. A write is
	 * told to end with them; a read, or a write that reads first, is ended when the page is left (this
	 * file's head).
	 */
	const run = <T>(
		store: StoreName,
		mode: IDBTransactionMode,
		ask: (objects: IDBObjectStore) => () => T,
		reads = mode === 'readonly'
	) =>
		new Promise<T>((resolve, reject) => {
			const transaction = db.transaction(store, mode);
			const read = ask(transaction.objectStore(store));
			if (reads) running.add(transaction);
			else transaction.commit?.();
			const answered = awaitAnswer(reject, reads);
			transaction.oncomplete = () => {
				running.delete(transaction);
				if (answered()) resolve(read());
				else gotLateAnswer();
			};
			// A request that fails aborts its transaction.
			transaction.onabort = () => {
				running.delete(transaction);
				if (answered()) reject(transaction.error ?? new DOMException('Aborted', 'AbortError'));
				else gotLateAnswer();
			};
		});
	const nothing = () => undefined;
	const range = (prefix: string) => IDBKeyRange.bound(prefix, `${prefix}\uffff`);
	return {
		get: <T>(store: StoreName, key: string) =>
			run(store, 'readonly', (objects) => {
				const request = objects.get(key) as IDBRequest<T | undefined>;
				return () => request.result;
			}),
		put: (store, key, value) =>
			run(store, 'readwrite', (objects) => {
				objects.put(value, key);
				return nothing;
			}),
		replace: (store, key, value) =>
			run(
				store,
				'readwrite',
				(objects) => {
					const found = objects.getKey(key);
					found.onsuccess = () => {
						if (found.result !== undefined) objects.put(value, key);
						try {
							// All is asked now: it needs no more of the page.
							objects.transaction.commit();
						} catch {
							// A browser that can't be told, or takes it badly: it ends by itself.
						}
					};
					return () => found.result !== undefined;
				},
				true
			),
		delete: (store, key) =>
			run(store, 'readwrite', (objects) => {
				objects.delete(key);
				return nothing;
			}),
		deletePrefix: (store, prefix) =>
			run(store, 'readwrite', (objects) => {
				objects.delete(range(prefix));
				return nothing;
			}),
		entries: <T>(store: StoreName, prefix: string) =>
			run(store, 'readonly', (objects) => {
				const keys = objects.getAllKeys(range(prefix));
				const values = objects.getAll(range(prefix)) as IDBRequest<T[]>;
				return () =>
					keys.result.map((key, index): [string, T] => [String(key), values.result[index]]);
			}),
		keys: (store, prefix) =>
			run(store, 'readonly', (objects) => {
				const keys = objects.getAllKeys(range(prefix));
				return () => keys.result.map(String);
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
		replace: async (store, key, value) => {
			const found = objects(store).has(key);
			if (found) objects(store).set(key, value);
			return found;
		},
		delete: async (store, key) => {
			objects(store).delete(key);
		},
		deletePrefix: async (store, prefix) => {
			for (const key of matching(store, prefix)) objects(store).delete(key);
		},
		entries: async <T>(store: StoreName, prefix: string) =>
			matching(store, prefix).map((key): [string, T] => [key, objects(store).get(key) as T]),
		keys: async (store, prefix) => matching(store, prefix)
	};
}

/** The reads that have not ended, those given up on among them. */
const running = new Set<IDBTransaction>();

let returns = 0;
/** What else lets go as the page is left (`onLeave`). */
const leaving = new Set<() => void>();
/** While the page is left: settles once it is shown again, never for one that is gone. */
let shown: Promise<void> | undefined;
let show: () => void = () => undefined;

/**
 * The page is left, perhaps for the browser's back/forward cache: nothing of it may keep the next page
 * from the database (this file's head). Its reads end and are made again when it is shown; the writes
 * under way were told to end, and closing waits for them. An open under way is closed as it answers.
 */
function leave() {
	shown ??= new Promise((resolve) => (show = resolve));
	for (const letGo of [...leaving]) letGo();
	for (const left of [...waiting]) left();
	for (const transaction of running) {
		try {
			transaction.abort();
		} catch {
			// It has ended.
		}
	}
	running.clear();
	connection?.close();
	adoptable?.close();
	connection = undefined;
	adoptable = undefined;
	opening = inMemory ? opening : undefined;
}

function comeBack(kept: boolean) {
	if (kept) {
		returns++;
		// What was given up on ended as the page was left, and answers no more: asked again now.
		gotLateAnswer();
	}
	shown = undefined;
	show();
}

/** Until a document that started hidden is first shown: settles then (this file's head). */
let unseen: Promise<void> | undefined;

/** The page that seals the sign-in's tokens works wherever it is: it is never held back. */
const SIGN_IN_PAGE = /\/login\/moodle-remote\/?$/;

function holdUntilSeen() {
	if (document.visibilityState !== 'hidden' || SIGN_IN_PAGE.test(location.pathname)) return;
	let seen!: () => void;
	unseen = new Promise((resolve) => (seen = resolve));
	// Looked at again on every sign of being shown: some browsers send only pageshow or focus to a page
	// opened in the background, prepared in advance or restored after a restart. A press or a key lets
	// go whatever the page says of itself: whoever presses is looking (a web view that never says it is
	// visible would otherwise stay blank).
	const signs = [
		[document, 'visibilitychange'],
		[window, 'pageshow'],
		[window, 'focus'],
		[window, 'pointerdown'],
		[window, 'keydown']
	] as const;
	const look = (event?: Event) => {
		const used = event?.type === 'pointerdown' || event?.type === 'keydown';
		if (document.visibilityState === 'hidden' && !used) return;
		for (const [target, type] of signs) target.removeEventListener(type, look, { capture: true });
		unseen = undefined;
		seen();
	};
	for (const [target, type] of signs) target.addEventListener(type, look, { capture: true });
	// Shown between the first look and the listeners: let go at once.
	look();
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
	holdUntilSeen();
	// First of all on the way back: what the page was doing goes on right after.
	window.addEventListener('pagehide', leave);
	window.addEventListener('pageshow', (event) => comeBack(event.persisted), true);
	document.addEventListener('resume', () => returns++, true);
}

/**
 * Calls `letGo` when the page is left, for what would keep other pages waiting on it (a Web Lock), until
 * the function given back is called.
 */
export function onLeave(letGo: () => void): () => void {
	leaving.add(letGo);
	return () => void leaving.delete(letGo);
}

/** Once the page is in view; at once, unless it was left. */
export async function inView(): Promise<void> {
	while (shown || unseen) await (shown ?? unseen);
}

/**
 * Which stay on this page it is: another one once the browser put the page aside (its back/forward cache,
 * a frozen tab) and showed it again. Meanwhile another page may have written something newer or signed
 * the account out, so a write is given the visit its data is of, and none of an earlier one is made.
 */
export function visit(): number {
	return returns;
}

/**
 * Runs `operation`, once more on a new connection when the first one fails: another tab's upgrade or
 * the browser itself can take a connection away between any two calls, and at the start of the app
 * nothing would catch it.
 */
async function reading<T>(operation: (stores: Backend) => Promise<T>): Promise<T> {
	let failed = false;
	for (;;) {
		if (shown || unseen) await inView();
		const used = backend();
		try {
			return await operation(await used);
		} catch (error) {
			if (error instanceof PutAside) continue;
			// Not answering already: asking at once again would only wait as long again.
			if (failed || error instanceof StorageNotAnswering) throw error;
			renew(used);
			failed = true;
		}
	}
}

/**
 * Makes a write of the visit `since`. Once more only where the connection was gone before the write could
 * begin; one that ended without being made (the browser ended it, a disk failed) counts as not
 * answered (this file's head). No room, or a value that can't be kept, is said as it is.
 */
async function writing<T>(operation: (stores: Backend) => Promise<T>, since: number): Promise<T> {
	const attempt = async () => {
		if (shown || unseen) await inView();
		const used = backend();
		const stores = await used;
		if (since !== returns) throw new StorageNotAnswering();
		return operation(stores).catch((error: unknown) => {
			if (!(error instanceof StorageNotAnswering)) renew(used);
			throw error;
		});
	};
	const named = (error: unknown) => (error instanceof Error ? error.name : '');
	try {
		return await attempt().catch((error: unknown) => {
			if (named(error) === 'InvalidStateError') return attempt();
			throw error;
		});
	} catch (error) {
		if (['QuotaExceededError', 'DataCloneError'].includes(named(error))) throw error;
		// It did answer: whoever waits to read what is stored now can.
		if (!(error instanceof StorageNotAnswering)) gotLateAnswer();
		throw new StorageNotAnswering();
	}
}

export function idbGet<T>(store: StoreName, key: string): Promise<T | undefined> {
	return reading((stores) => stores.get<T>(store, key));
}

/** Writes `value`, worked out during the visit `since` (`visit`). So do the removals below. */
export function idbPut(
	store: StoreName,
	key: string,
	value: unknown,
	since = visit()
): Promise<void> {
	return writing((stores) => stores.put(store, key, value), since);
}

/**
 * Writes `value` over the record at `key`, and nothing where there is none: another tab may have removed
 * it just now. Whether there was one.
 */
export function idbReplace(
	store: StoreName,
	key: string,
	value: unknown,
	since = visit()
): Promise<boolean> {
	return writing((stores) => stores.replace(store, key, value), since);
}

export function idbDelete(store: StoreName, key: string, since = visit()): Promise<void> {
	return writing((stores) => stores.delete(store, key), since);
}

export function idbDeletePrefix(store: StoreName, prefix: string, since = visit()): Promise<void> {
	return writing((stores) => stores.deletePrefix(store, prefix), since);
}

/** The records whose key starts with `prefix`, in key order. */
export function idbEntries<T>(store: StoreName, prefix: string): Promise<Array<[string, T]>> {
	return reading((stores) => stores.entries<T>(store, prefix));
}

/** The keys that start with `prefix`, without reading their records. */
export function idbKeys(store: StoreName, prefix: string): Promise<string[]> {
	return reading((stores) => stores.keys(store, prefix));
}

/** Whether this tab keeps the stores in memory, IndexedDB having failed to open: they end with it. */
export async function idbVolatile(): Promise<boolean> {
	return reading(async () => inMemory);
}
