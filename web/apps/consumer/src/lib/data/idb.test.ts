import { afterEach, describe, expect, it, vi } from 'vitest';

/** A fresh copy of the module, so each test opens its own database. */
const load = async () => {
	vi.resetModules();
	return import('./idb.ts');
};

/** An `indexedDB` whose open request ends the way `settle` says, or never. */
function failingIndexedDb(settle?: (request: { onerror: (() => void) | null }) => void) {
	return {
		open: () => {
			const request = { error: new DOMException('Internal error', 'UnknownError'), onerror: null };
			if (settle) setTimeout(() => settle(request), 0);
			return request;
		}
	};
}

async function roundTrip(idb: Awaited<ReturnType<typeof load>>) {
	await idb.idbPut('vault', 'acct/a/account', 1);
	await idb.idbPut('vault', 'acct/a/secrets', 2);
	await idb.idbPut('vault', 'acct/b/account', 0);
	expect(await idb.idbReplace('vault', 'acct/b/account', 3)).toBe(true);
	expect(await idb.idbReplace('vault', 'acct/c/account', 4)).toBe(false);
	expect(await idb.idbGet('vault', 'acct/a/secrets')).toBe(2);
	expect(await idb.idbEntries('vault', 'acct/')).toEqual([
		['acct/a/account', 1],
		['acct/a/secrets', 2],
		['acct/b/account', 3]
	]);
	await idb.idbDeletePrefix('vault', 'acct/a/');
	await idb.idbDelete('vault', 'acct/b/account');
	expect(await idb.idbEntries('vault', 'acct/')).toEqual([]);
	expect(await idb.idbGet('cache', 'acct/a/secrets')).toBeUndefined();
}

describe('idb', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	it('keeps the stores in memory where there is no IndexedDB', async () => {
		vi.stubGlobal('indexedDB', undefined);
		await roundTrip(await load());
	});

	it('falls back to memory when the database fails to open', async () => {
		vi.stubGlobal(
			'indexedDB',
			failingIndexedDb((request) => request.onerror?.())
		);
		await roundTrip(await load());
	});
});

/** A database in memory with the little of IndexedDB idb.ts uses: get and put, and closing. */
function fakeDatabase() {
	const data = new Map<string, unknown>();
	const db = {
		closed: false,
		objectStoreNames: { contains: () => true },
		createObjectStore: () => undefined,
		onversionchange: null as (() => void) | null,
		onclose: null as (() => void) | null,
		close() {
			db.closed = true;
		},
		transaction(store: string) {
			if (db.closed)
				throw new DOMException('The database connection is closing.', 'InvalidStateError');
			const transaction = {
				oncomplete: null as (() => void) | null,
				onerror: null as (() => void) | null,
				onabort: null as (() => void) | null,
				error: null,
				objectStore: () => ({
					get: (key: string) => ({ result: data.get(`${store}/${key}`) }),
					put: (value: unknown, key: string) => (
						data.set(`${store}/${key}`, value),
						{ result: key }
					)
				})
			};
			setTimeout(() => transaction.oncomplete?.(), 0);
			return transaction;
		}
	};
	return db;
}

/** An `indexedDB` whose opens, in order, never answer (`hang`) or open `db`; it counts them. */
function scriptedIndexedDb(db: ReturnType<typeof fakeDatabase>, ...plan: ('hang' | 'open')[]) {
	const opens: { onsuccess: (() => void) | null; result?: unknown }[] = [];
	return {
		opens,
		open: () => {
			const request = {
				onsuccess: null as (() => void) | null,
				onerror: null,
				onupgradeneeded: null,
				result: db as unknown
			};
			const step = plan[opens.length] ?? 'open';
			opens.push(request);
			if (step === 'open') setTimeout(() => request.onsuccess?.(), 0);
			return request;
		}
	};
}

describe('an open that does not answer', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	it('is tried once more, and then said: never taken for an empty database', async () => {
		vi.useFakeTimers();
		const indexedDB = scriptedIndexedDb(fakeDatabase(), 'hang', 'hang', 'open');
		vi.stubGlobal('indexedDB', indexedDB);
		const idb = await load();
		const read = idb.idbGet('meta', 'activeAccountId');
		const failed = expect(read).rejects.toBeInstanceOf(idb.StorageNotAnswering);
		await vi.advanceTimersByTimeAsync(idb.OPEN_TIMEOUT_MS);
		expect(indexedDB.opens).toHaveLength(2);
		await vi.advanceTimersByTimeAsync(idb.OPEN_TIMEOUT_MS);
		await failed;
		// Nothing in memory took its place: a write is refused rather than kept where it would be lost.
		const write = idb.idbPut('meta', 'activeAccountId', null);
		await vi.advanceTimersByTimeAsync(1);
		// The next call asks the database again, and gets it.
		await write;
		expect(indexedDB.opens).toHaveLength(3);
		expect(await idb.idbVolatile()).toBe(false);
	});

	it('is answered by the second open', async () => {
		vi.useFakeTimers();
		const indexedDB = scriptedIndexedDb(fakeDatabase(), 'hang', 'open');
		vi.stubGlobal('indexedDB', indexedDB);
		const idb = await load();
		const write = idb.idbPut('meta', 'activeAccountId', 'a');
		await vi.advanceTimersByTimeAsync(idb.OPEN_TIMEOUT_MS + 10);
		await write;
		vi.useRealTimers();
		expect(await idb.idbGet('meta', 'activeAccountId')).toBe('a');
		expect(indexedDB.opens).toHaveLength(2);
	});
});

describe('a slow device', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	it('answering after the app said it did not, lets the page go on', async () => {
		vi.useFakeTimers();
		const indexedDB = scriptedIndexedDb(fakeDatabase(), 'hang', 'hang');
		vi.stubGlobal('indexedDB', indexedDB);
		const idb = await load();
		const read = idb.idbGet('meta', 'activeAccountId');
		const failed = expect(read).rejects.toBeInstanceOf(idb.StorageNotAnswering);
		await vi.advanceTimersByTimeAsync(2 * idb.OPEN_TIMEOUT_MS);
		await failed;
		let answered = false;
		void idb.storageAnswered().then(() => (answered = true));
		await vi.advanceTimersByTimeAsync(1);
		expect(answered).toBe(false);
		// The database, created at last, answers the first open.
		indexedDB.opens[0]!.onsuccess?.();
		await vi.advanceTimersByTimeAsync(1);
		expect(answered).toBe(true);
	});
});
