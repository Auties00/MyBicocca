/*
 * IndexedDB's four stores in memory for tests, standing in for idb.ts' functions (vi.mock), kept on
 * the global object so that they outlive vi.resetModules (the page loaded again, the next start).
 * A test injects a failure per operation and store, or holds an operation until a gate opens.
 */
import type { StoreName } from '#lib/data/idb.ts';

/** `getAll`: the reading of a list alone, `entries` that of its keys too. */
type Operation = 'get' | 'put' | 'delete' | 'deletePrefix' | 'entries' | 'getAll';
type Step = `${Operation}:${StoreName}`;

export interface MemoryStorage {
	stores: Record<StoreName, Map<string, unknown>>;
	/** What an operation throws, while set. */
	fail: Partial<Record<Step, () => Error>>;
	/** What an operation waits for before it is done, while set. */
	gate: Partial<Record<Step, Promise<void>>>;
	/** Storage in memory only, as a browser that refused it gives (idb.ts' idbVolatile). */
	volatile: boolean;
}

const KEY = '__mybicoccaMemoryStorage';

/** The shared stores. */
export function memoryStorage(): MemoryStorage {
	const global = globalThis as unknown as Record<string, MemoryStorage | undefined>;
	global[KEY] ??= {
		stores: { keys: new Map(), vault: new Map(), meta: new Map(), cache: new Map() },
		fail: {},
		gate: {},
		volatile: false
	};
	return global[KEY];
}

/** Empties the stores and clears every failure and gate. */
export function resetMemoryStorage(): void {
	const storage = memoryStorage();
	for (const store of Object.values(storage.stores)) store.clear();
	storage.fail = {};
	storage.gate = {};
	storage.volatile = false;
}

async function step(operation: Operation, store: StoreName) {
	const storage = memoryStorage();
	const name: Step = `${operation}:${store}`;
	await storage.gate[name];
	const failure = storage.fail[name];
	if (failure) throw failure();
	return storage.stores[store];
}

/** idb.ts' reads and writes over the shared stores. */
export function memoryIdb() {
	return {
		idbGet: async <T>(store: StoreName, key: string) =>
			(await step('get', store)).get(key) as T | undefined,
		idbPut: async (store: StoreName, key: string, value: unknown) => {
			(await step('put', store)).set(key, value);
		},
		idbReplace: async (store: StoreName, key: string, value: unknown) => {
			const records = await step('put', store);
			const found = records.has(key);
			if (found) records.set(key, value);
			return found;
		},
		idbDelete: async (store: StoreName, key: string) => {
			(await step('delete', store)).delete(key);
		},
		idbDeletePrefix: async (store: StoreName, prefix: string) => {
			const records = await step('deletePrefix', store);
			for (const key of [...records.keys()]) if (key.startsWith(prefix)) records.delete(key);
		},
		idbEntries: async <T>(store: StoreName, prefix: string) => {
			await step('getAll', store);
			return [...(await step('entries', store))].filter(([key]) => key.startsWith(prefix)) as Array<
				[string, T]
			>;
		},
		idbKeys: async (store: StoreName, prefix: string) =>
			[...(await step('entries', store)).keys()].filter((key) => key.startsWith(prefix)),
		idbVolatile: async () => memoryStorage().volatile
	};
}

/** Web Locks for tests: one holder per name at a time, the rest waiting in turn; `query` as the browser's. */
export function memoryLocks() {
	const held = new Set<string>();
	const pending = new Map<string, number>();
	const tails = new Map<string, Promise<unknown>>();
	return {
		held,
		request<T>(
			name: string,
			options:
				{ signal?: AbortSignal; ifAvailable?: boolean } | ((lock: object | null) => Promise<T>),
			then?: (lock: object | null) => Promise<T>
		): Promise<T> {
			const signal = typeof options === 'function' ? undefined : options.signal;
			const run = typeof options === 'function' ? options : then!;
			if (
				typeof options !== 'function' &&
				options.ifAvailable &&
				(held.has(name) || pending.get(name))
			)
				return Promise.resolve(null).then(run);
			pending.set(name, (pending.get(name) ?? 0) + 1);
			const mine = (tails.get(name) ?? Promise.resolve()).then(async () => {
				pending.set(name, pending.get(name)! - 1);
				signal?.throwIfAborted();
				held.add(name);
				try {
					return await run({ name });
				} finally {
					held.delete(name);
				}
			});
			tails.set(
				name,
				mine.catch(() => undefined)
			);
			if (!signal) return mine;
			return new Promise<T>((resolve, reject) => {
				signal.addEventListener('abort', () => reject(signal.reason as Error));
				mine.then(resolve, reject);
			});
		},
		async query() {
			return {
				held: [...held].map((name) => ({ name })),
				pending: [...pending].flatMap(([name, count]) => (count > 0 ? [{ name }] : []))
			};
		}
	};
}
