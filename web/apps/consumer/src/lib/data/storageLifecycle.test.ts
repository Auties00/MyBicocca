/*
 * The storage of a page that is slow to answer or left while it opens (idb.ts), what
 * reads it (storedRecord.ts, vault.ts) and how the page goes on once it answers (storageResume.ts).
 * Each test fails without the behaviour it is named for.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const load = async () => {
	vi.resetModules();
	return import('./idb.ts');
};

/** A database in memory with get, put, cursors, closing and its events. */
function fakeDatabase(data = new Map<string, unknown>()) {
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
			const t = {
				oncomplete: null as (() => void) | null,
				onerror: null,
				onabort: null,
				error: null,
				objectStore: () => ({
					get: (key: string) => ({ result: data.get(`${store}/${key}`) }),
					put: (value: unknown, key: string) => (
						data.set(`${store}/${key}`, value),
						{ result: key }
					)
				})
			};
			setTimeout(() => t.oncomplete?.(), 0);
			return t;
		}
	};
	return db;
}

type Request = {
	onsuccess: (() => void) | null;
	onerror: (() => void) | null;
	onupgradeneeded: (() => void) | null;
	result: unknown;
	error: DOMException | null;
};

/** An `indexedDB` whose opens the test answers by hand, each on a database of its own over shared data. */
function handIndexedDb() {
	const data = new Map<string, unknown>();
	const opens: { request: Request; db: ReturnType<typeof fakeDatabase> }[] = [];
	return {
		opens,
		open: () => {
			const db = fakeDatabase(data);
			const request: Request = {
				onsuccess: null,
				onerror: null,
				onupgradeneeded: null,
				result: db,
				error: null
			};
			opens.push({ request, db });
			return request;
		}
	};
}

/** `BroadcastChannel` as the module uses it: what is said on each, whether it listens, and its closing. */
function channels() {
	const made: {
		name: string;
		said: unknown[];
		closed: boolean;
		onmessage: ((event: unknown) => void) | null;
	}[] = [];
	vi.stubGlobal(
		'BroadcastChannel',
		class {
			said: unknown[] = [];
			closed = false;
			onmessage: ((event: unknown) => void) | null = null;
			name: string;
			constructor(name: string) {
				this.name = name;
				made.push(this);
			}
			postMessage(message: unknown) {
				if (this.closed) throw new DOMException('Channel is closed', 'InvalidStateError');
				this.said.push(message);
			}
			close() {
				this.closed = true;
			}
		}
	);
	return made;
}

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

describe('a page left while it opens the database', () => {
	it('is told by a page whose open is kept waiting, until the open answers', async () => {
		vi.useFakeTimers();
		const made = channels();
		const indexedDB = handIndexedDb();
		vi.stubGlobal('indexedDB', indexedDB);
		const idb = await load();
		const read = idb.idbGet('meta', 'x');
		expect(made).toHaveLength(1);
		const [channel] = made;
		// Listening is what lets Chrome drop this page, frozen, when the next one's message comes.
		expect(channel!.onmessage).not.toBeNull();
		// Not at once: a page just left may still be finishing its open, and the writes waiting for it.
		await vi.advanceTimersByTimeAsync(idb.WAITING_MS - 1);
		expect(channel!.said).toHaveLength(0);
		// Then again and again: the page left may not have been frozen yet at the first.
		await vi.advanceTimersByTimeAsync(2 * idb.WAITING_MS);
		expect(channel!.said).toHaveLength(2);
		expect(channel!.closed).toBe(false);
		indexedDB.opens[0]!.request.onsuccess!();
		await vi.advanceTimersByTimeAsync(10 * idb.WAITING_MS);
		await read;
		expect(channel!.closed).toBe(true);
		expect(channel!.said).toHaveLength(2);
	});

	it('stops listening when the open fails, too', async () => {
		vi.useFakeTimers();
		const made = channels();
		const indexedDB = handIndexedDb();
		vi.stubGlobal('indexedDB', indexedDB);
		const idb = await load();
		const read = idb.idbGet('meta', 'x');
		indexedDB.opens[0]!.request.error = new DOMException('Internal error', 'UnknownError');
		indexedDB.opens[0]!.request.onerror!();
		await read;
		expect(made[0]!.closed).toBe(true);
		expect(vi.getTimerCount()).toBe(0);
		expect(await idb.idbVolatile()).toBe(true);
	});

	it('goes on listening after it is given up on, until it answers', async () => {
		vi.useFakeTimers();
		const made = channels();
		const indexedDB = handIndexedDb();
		vi.stubGlobal('indexedDB', indexedDB);
		const idb = await load();
		const failed = expect(idb.idbGet('meta', 'x')).rejects.toBeInstanceOf(idb.StorageNotAnswering);
		await vi.advanceTimersByTimeAsync(2 * idb.OPEN_TIMEOUT_MS);
		await failed;
		expect(made.map((channel) => channel.closed)).toEqual([false, false]);
		for (const { request } of indexedDB.opens) request.onsuccess!();
		expect(made.map((channel) => channel.closed)).toEqual([true, true]);
	});

	it('opens as ever where channels are missing or refused', async () => {
		const refused = class {
			constructor() {
				throw new DOMException('denied', 'SecurityError');
			}
		};
		for (const channel of [undefined, refused]) {
			vi.stubGlobal('BroadcastChannel', channel);
			const indexedDB = handIndexedDb();
			vi.stubGlobal('indexedDB', indexedDB);
			const idb = await load();
			const read = idb.idbGet('meta', 'x');
			indexedDB.opens[0]!.request.onsuccess!();
			await expect(read).resolves.toBeUndefined();
			expect(await idb.idbVolatile()).toBe(false);
		}
	});

	it('asks for no Web Lock: Chrome 135 never caches a page again that held one', async () => {
		channels();
		const request = vi.fn(async () => undefined);
		vi.stubGlobal('navigator', { locks: { request } });
		const indexedDB = handIndexedDb();
		vi.stubGlobal('indexedDB', indexedDB);
		const idb = await load();
		const read = idb.idbGet('meta', 'x');
		indexedDB.opens[0]!.request.onsuccess!();
		await read;
		expect(request).not.toHaveBeenCalled();
	});
});

describe('a connection', () => {
	it('lets go of a connection another tab upgrades past, or the browser drops, and opens again', async () => {
		const indexedDB = handIndexedDb();
		vi.stubGlobal('indexedDB', indexedDB);
		const idb = await load();
		const first = idb.idbGet('meta', 'x');
		indexedDB.opens[0]!.request.onsuccess!();
		await first;
		indexedDB.opens[0]!.db.onversionchange!();
		expect(indexedDB.opens[0]!.db.closed).toBe(true);
		const second = idb.idbGet('meta', 'x');
		await vi.waitFor(() => expect(indexedDB.opens).toHaveLength(2));
		indexedDB.opens[1]!.request.onsuccess!();
		await second;
		indexedDB.opens[1]!.db.onclose!();
		const third = idb.idbGet('meta', 'x');
		await vi.waitFor(() => expect(indexedDB.opens).toHaveLength(3));
		indexedDB.opens[2]!.request.onsuccess!();
		await third;
	});
});

describe('an open that answers late (opens of 5 and 9 s)', () => {
	it('is kept and used: the next read takes it, no new open, no reload needed', async () => {
		vi.useFakeTimers();
		const indexedDB = handIndexedDb();
		vi.stubGlobal('indexedDB', indexedDB);
		const idb = await load();
		const read = idb.idbGet('meta', 'x');
		const failed = expect(read).rejects.toBeInstanceOf(idb.StorageNotAnswering);
		await vi.advanceTimersByTimeAsync(2 * idb.OPEN_TIMEOUT_MS);
		await failed;
		let answered = false;
		void idb.storageAnswered().then(() => (answered = true));
		// The first open answers at 9 s.
		indexedDB.opens[0]!.request.onsuccess!();
		await vi.advanceTimersByTimeAsync(1);
		expect(answered).toBe(true);
		const again = idb.idbGet('meta', 'x');
		await vi.advanceTimersByTimeAsync(1);
		await expect(again).resolves.toBeUndefined();
		expect(indexedDB.opens).toHaveLength(2);
		// The second late answer is closed: one connection only.
		indexedDB.opens[1]!.request.onsuccess!();
		expect(indexedDB.opens[1]!.db.closed).toBe(true);
	});

	it.each([true, false])(
		'and fails is asked again, and told of only if that opens (%s)',
		async (opens) => {
			vi.useFakeTimers();
			const indexedDB = handIndexedDb();
			vi.stubGlobal('indexedDB', indexedDB);
			const idb = await load();
			const failed = expect(idb.idbGet('meta', 'x')).rejects.toBeInstanceOf(
				idb.StorageNotAnswering
			);
			await vi.advanceTimersByTimeAsync(2 * idb.OPEN_TIMEOUT_MS);
			await failed;
			let answered = false;
			void idb.storageAnswered().then(() => (answered = true));
			indexedDB.opens[0]!.request.onerror!();
			await vi.advanceTimersByTimeAsync(1);
			expect(answered).toBe(false);
			expect(indexedDB.opens).toHaveLength(3);
			const again = indexedDB.opens[2]!;
			if (opens) again.request.onsuccess!();
			else again.request.onerror!();
			await vi.advanceTimersByTimeAsync(idb.OPEN_TIMEOUT_MS);
			// Told of a storage that fails, the page would read its accounts again and find none.
			expect(answered).toBe(opens);
			expect(indexedDB.opens).toHaveLength(3);
			if (!opens) return;
			const next = idb.idbPut('meta', 'x', 1);
			await vi.advanceTimersByTimeAsync(1);
			await next;
			expect(await idb.idbVolatile()).toBe(false);
			expect(indexedDB.opens).toHaveLength(3);
		}
	);

	it.each(['late', 'asked for again'])(
		'(%s) is closed and not told of once this tab went on in memory',
		async (which) => {
			vi.useFakeTimers();
			const indexedDB = handIndexedDb();
			vi.stubGlobal('indexedDB', indexedDB);
			const idb = await load();
			const failed = expect(idb.idbGet('meta', 'x')).rejects.toBeInstanceOf(
				idb.StorageNotAnswering
			);
			await vi.advanceTimersByTimeAsync(2 * idb.OPEN_TIMEOUT_MS);
			await failed;
			let answered = false;
			void idb.storageAnswered().then(() => (answered = true));
			if (which === 'asked for again') indexedDB.opens[0]!.request.onerror!();
			const late = indexedDB.opens.at(-1)!;
			const read = idb.idbGet('meta', 'x');
			await vi.advanceTimersByTimeAsync(1);
			indexedDB.opens.at(-1)!.request.onerror!();
			await read;
			expect(await idb.idbVolatile()).toBe(true);
			late.request.onsuccess!();
			await vi.advanceTimersByTimeAsync(1);
			expect(late.db.closed).toBe(true);
			expect(answered).toBe(false);
		}
	);

	it('is closed, nobody having taken it, when another tab upgrades past it or the browser drops it', async () => {
		vi.useFakeTimers();
		for (const event of ['onversionchange', 'onclose'] as const) {
			const indexedDB = handIndexedDb();
			vi.stubGlobal('indexedDB', indexedDB);
			const idb = await load();
			const failed = expect(idb.idbGet('meta', 'x')).rejects.toBeInstanceOf(
				idb.StorageNotAnswering
			);
			await vi.advanceTimersByTimeAsync(2 * idb.OPEN_TIMEOUT_MS);
			await failed;
			const [late] = indexedDB.opens;
			late!.request.onsuccess!();
			late!.db[event]!();
			if (event === 'onversionchange') expect(late!.db.closed).toBe(true);
			// Not handed on closed: the next read opens anew.
			const again = idb.idbGet('meta', 'x');
			await vi.advanceTimersByTimeAsync(1);
			expect(indexedDB.opens, event).toHaveLength(3);
			indexedDB.opens[2]!.request.onsuccess!();
			await vi.advanceTimersByTimeAsync(1);
			await expect(again).resolves.toBeUndefined();
		}
	});
});

describe('vault.entries with a key that gets no answer', () => {
	it('says so, rather than 0 accounts', async () => {
		vi.resetModules();
		vi.doMock('./idb.ts', async (original) => {
			const real = await original<typeof import('./idb.ts')>();
			return {
				...real,
				idbEntries: async () => [
					['acct/a/account', { iv: new Uint8Array(12), data: new ArrayBuffer(8) }]
				],
				idbGet: async () => {
					throw new real.StorageNotAnswering();
				}
			};
		});
		const { vault } = await import('./vault.ts');
		const { StorageNotAnswering } = await import('./idb.ts');
		await expect(vault.entries('acct/')).rejects.toBeInstanceOf(StorageNotAnswering);
		vi.doUnmock('./idb.ts');
	});
});

describe('a record read before it is written (storedRecord.ts)', () => {
	it('keeps a change made while storage gives no answer, and merges it once it answers', async () => {
		vi.resetModules();
		const { StoredRecord } = await import('./storedRecord.ts');
		const { StorageNotAnswering } = await import('./idb.ts');
		const disk = new Map<string, unknown>([['fav', { 1: true, 2: true, 3: true }]]);
		let answer = false;
		let answered!: () => void;
		const written: unknown[] = [];
		const record = new StoredRecord<Record<number, boolean>>('fav', {
			persistence: {
				read: async (key) => {
					if (!answer) throw new StorageNotAnswering();
					return { updatedAt: 0, data: disk.get(key) };
				},
				write: async (key, entry) => {
					written.push(entry.data);
					disk.set(key, entry.data);
				},
				remove: async () => undefined,
				entries: async () => []
			},
			answered: () => new Promise<void>((done) => (answered = done))
		});
		await record.change((stored) => ({ ...stored, 9: true }));
		expect(record.unreadable).toBe(true);
		expect(written).toEqual([]);
		expect(disk.get('fav')).toEqual({ 1: true, 2: true, 3: true });
		answer = true;
		answered();
		await vi.waitFor(() => expect(written).toHaveLength(1));
		expect(disk.get('fav')).toEqual({ 1: true, 2: true, 3: true, 9: true });
	});
});

describe('going on once storage answers (storageResume.ts)', () => {
	const memory = () => {
		const map = new Map<string, string>();
		return {
			getItem: (k: string) => map.get(k) ?? null,
			setItem: (k: string, v: string) => void map.set(k, v)
		};
	};

	it('goes on in place, with no reload, where the accounts are read this time', async () => {
		const { resumeWhenStorageAnswers } = await import('./storageResume.ts');
		const reload = vi.fn();
		const goOn = vi.fn(async () => undefined);
		const result = await resumeWhenStorageAnswers({
			answered: async () => undefined,
			retry: async () => true,
			goOn,
			reload,
			storage: memory()
		});
		expect(result).toBe('went on');
		expect(goOn).toHaveBeenCalledTimes(1);
		expect(reload).not.toHaveBeenCalled();
	});

	it('reloads at most once per tab, storage blocked or not: then the message stays', async () => {
		const { resumeWhenStorageAnswers } = await import('./storageResume.ts');
		for (const blocked of [false, true]) {
			const storage = blocked
				? {
						getItem: () => {
							throw new DOMException('denied', 'SecurityError');
						},
						setItem: () => {
							throw new DOMException('denied', 'SecurityError');
						}
					}
				: memory();
			const history = {
				state: null as unknown,
				replaceState(state: unknown) {
					history.state = state;
				}
			};
			const reload = vi.fn();
			const options = {
				answered: async () => undefined,
				retry: async () => false,
				goOn: async () => undefined,
				reload,
				storage,
				history
			};
			expect(await resumeWhenStorageAnswers(options)).toBe('reloaded');
			expect(await resumeWhenStorageAnswers(options)).toBe('stays');
			expect(reload, String(blocked)).toHaveBeenCalledTimes(1);
		}
	});
});

describe('the words of the error page for storage that gives no answer', () => {
	it('are the approved ones, in Italian and English, on the page that says it', async () => {
		const { readFileSync } = await import('node:fs');
		const words = (locale: string) =>
			JSON.parse(
				readFileSync(new URL(`../../../messages/${locale}/common.json`, import.meta.url), 'utf8')
			).common_error_storage_not_answering;
		expect(words('it')).toBe(
			'MyBicocca non riesce a leggere i dati salvati in questo browser. Se è aperta anche in altre schede, chiudile e riprova. Se non basta, chiudi e riapri il browser.'
		);
		expect(words('en')).toBe(
			"MyBicocca can't read the data it saved in this browser. If it's open in other tabs too, close them and try again. If that doesn't help, close and reopen the browser."
		);
		const errorPage = readFileSync(new URL('../../routes/+error.svelte', import.meta.url), 'utf8');
		expect(errorPage).toMatch(
			/page\.error\?\.storageNotAnswering\s*\?\s*m\.common_error_storage_not_answering\(\)/
		);
	});
});

describe('a record whose storage is silent, then answers (storedRecord.ts)', () => {
	const harness = async (initial: unknown) => {
		vi.resetModules();
		const { StoredRecord, RETRY_WRITE_MS } = await import('./storedRecord.ts');
		const { StorageNotAnswering } = await import('./idb.ts');
		const state = { answering: false, writable: true, stored: initial as unknown, writes: 0 };
		let answered!: () => void;
		const shown: unknown[] = [];
		const record = new StoredRecord<unknown[]>('h', {
			onread: (value) => shown.push(value),
			persistence: {
				read: async () => {
					if (!state.answering) throw new StorageNotAnswering();
					return { updatedAt: 0, data: state.stored };
				},
				write: async (_key, entry) => {
					if (!state.writable) throw new StorageNotAnswering();
					state.writes++;
					state.stored = entry.data;
				},
				remove: async () => undefined,
				entries: async () => []
			},
			answered: () => new Promise<void>((done) => (answered = done))
		});
		return { record, state, shown, answer: () => answered(), RETRY_WRITE_MS };
	};

	it('shows what is stored with the changes made meanwhile: a clear stays a clear', async () => {
		const h = await harness(['a', 'b', 'c']);
		await h.record.change(() => []);
		h.state.answering = true;
		h.answer();
		await vi.waitFor(() => expect(h.state.writes).toBe(1));
		expect(h.shown.at(-1)).toEqual([]);
		expect(h.state.stored).toEqual([]);
	});

	it('undoes a clear made while silent with what was stored, not only what the screen had', async () => {
		const h = await harness(['a', 'b', 'c']);
		let cleared: unknown[] | undefined;
		await h.record.change((stored) => ((cleared = stored), []));
		await h.record.change(() => cleared ?? []);
		h.state.answering = true;
		h.answer();
		await vi.waitFor(() => expect(h.state.writes).toBe(1));
		expect(h.state.stored).toEqual(['a', 'b', 'c']);
	});

	it('writes a change whose write got no answer again by itself, not only at the next change', async () => {
		vi.useFakeTimers();
		const h = await harness([]);
		h.state.answering = true;
		h.state.writable = false;
		await h.record.change(() => ['x']);
		expect(h.state.writes).toBe(0);
		h.state.writable = true;
		await vi.advanceTimersByTimeAsync(h.RETRY_WRITE_MS + 10);
		expect(h.state.writes).toBe(1);
		expect(h.state.stored).toEqual(['x']);
	});
});

describe('reads that get no answer', () => {
	it('the cached pages say so, rather than none', async () => {
		vi.resetModules();
		vi.doMock('./idb.ts', async (original) => {
			const real = await original<typeof import('./idb.ts')>();
			return {
				...real,
				idbEntries: async () => [
					[
						'acct/a/-/k',
						{ updatedAt: 1, sealed: { iv: new Uint8Array(12), data: new ArrayBuffer(8) } }
					]
				],
				idbGet: async () => {
					throw new real.StorageNotAnswering();
				}
			};
		});
		const { idbPersistence } = await import('./queryStore.ts');
		await expect(idbPersistence.entries('acct/a', true)).rejects.toMatchObject({
			name: 'StorageNotAnswering'
		});
		vi.doUnmock('./idb.ts');
	});
});

describe('the writes of one record (storedRecord.ts)', () => {
	afterEach(() => vi.useRealTimers());

	/** A record whose every write waits until the test settles it: answered, or no answer. */
	const harness = async () => {
		vi.resetModules();
		const mod = await import('./storedRecord.ts');
		const { StorageNotAnswering } = await import('./idb.ts');
		const calls: { settled: boolean; settle(answered: boolean): void }[] = [];
		const disk = { value: ['a'] as unknown };
		const record = new mod.StoredRecord<string[]>('acct/x/-/list', {
			persistence: {
				read: async () => ({ updatedAt: 0, data: disk.value }),
				write: (_key, entry) =>
					new Promise<void>((resolve, reject) => {
						const call = {
							settled: false,
							settle(answered: boolean) {
								call.settled = true;
								if (!answered) return reject(new StorageNotAnswering());
								disk.value = entry.data;
								resolve();
							}
						};
						calls.push(call);
					}),
				remove: async () => undefined,
				entries: async () => []
			},
			answered: () => new Promise<void>(() => undefined)
		});
		await record.load();
		const tick = () => vi.advanceTimersByTimeAsync(0);
		/** Answers every write still waiting, through the retries, until none is left. */
		const answerAll = async () => {
			for (let round = 0; round < 5; round++) {
				await vi.advanceTimersByTimeAsync(mod.RETRY_WRITE_MS + 10);
				for (const call of calls.filter((c) => !c.settled)) call.settle(true);
				await tick();
			}
		};
		return { mod, record, calls, disk, tick, answerAll };
	};

	it('keeps the first change when its write gets no answer and the next one is written', async () => {
		vi.useFakeTimers();
		const h = await harness();
		void h.record.change((list) => [...(list ?? []), 'b']);
		await h.tick();
		void h.record.change((list) => [...(list ?? []), 'c']);
		await h.tick();
		// Where the second write runs beside the first, it is answered first.
		h.calls[1]?.settle(true);
		h.calls[0]!.settle(false);
		await h.tick();
		await h.answerAll();
		expect(h.disk.value).toEqual(['a', 'b', 'c']);
	});

	it('keeps both changes when neither write gets an answer, and writes both once one comes', async () => {
		vi.useFakeTimers();
		const h = await harness();
		void h.record.change((list) => [...(list ?? []), 'b']);
		await h.tick();
		void h.record.change((list) => [...(list ?? []), 'c']);
		await h.tick();
		h.calls[0]!.settle(false);
		await h.tick();
		h.calls[1]?.settle(false);
		await h.tick();
		await h.answerAll();
		expect(h.disk.value).toEqual(['a', 'b', 'c']);
	});

	it('keeps what it kept while held, and writes it once released (a sign-out that failed)', async () => {
		vi.useFakeTimers();
		const h = await harness();
		void h.record.change((list) => [...(list ?? []), 'b']);
		await h.tick();
		h.calls[0]!.settle(false);
		await h.tick();
		const held = await h.mod.holdRecords('acct/x');
		await vi.advanceTimersByTimeAsync(h.mod.RETRY_WRITE_MS * 3);
		expect(h.calls).toHaveLength(1);
		held.release();
		await h.tick();
		await h.answerAll();
		expect(h.disk.value).toEqual(['a', 'b']);
	});

	it('takes a write answered after the hold for what is stored, and drops what it kept once the sign-out is done', async () => {
		vi.useFakeTimers();
		const h = await harness();
		void h.record.change((list) => [...(list ?? []), 'b']);
		await h.tick();
		const holding = h.mod.holdRecords('acct/x');
		h.calls[0]!.settle(true);
		const held = await holding;
		held.discard();
		held.release();
		await h.answerAll();
		expect(h.calls).toHaveLength(1);
		expect(h.disk.value).toEqual(['a', 'b']);
	});

	it('keeps a change made while held, written once released (a star during a sign-out that fails)', async () => {
		vi.useFakeTimers();
		const h = await harness();
		const held = await h.mod.holdRecords('acct/x');
		await h.record.change((list) => [...(list ?? []), 'star']);
		await h.tick();
		expect(h.calls).toHaveLength(0);
		held.release();
		await h.tick();
		await h.answerAll();
		expect(h.disk.value).toEqual(['a', 'star']);
	});

	it('waits 5 s at most for a write under way that never ends', async () => {
		vi.useFakeTimers();
		const h = await harness();
		void h.record.change((list) => [...(list ?? []), 'b']);
		await h.tick();
		let done = false;
		void h.mod.holdRecords('acct/x').then(() => (done = true));
		await vi.advanceTimersByTimeAsync(5100);
		expect(done).toBe(true);
		// Ended at last, so that its lock on the record is not held into the next test.
		h.calls[0]!.settle(true);
		await h.tick();
	});

	it('writes nothing kept once its account signs out within the wait', async () => {
		vi.useFakeTimers();
		const h = await harness();
		void h.record.change((list) => [...(list ?? []), 'b']);
		await h.tick();
		h.calls[0]!.settle(false);
		await h.tick();
		await h.mod.holdRecords('acct/x');
		await vi.advanceTimersByTimeAsync(h.mod.RETRY_WRITE_MS * 3);
		expect(h.calls).toHaveLength(1);
		expect(h.disk.value).toEqual(['a']);
	});
});
