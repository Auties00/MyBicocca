/*
 * A page left while it uses the storage, the next one, and the first shown again (idb.ts' head), on the
 * IndexedDB of older WebKit: nothing of the page left keeps the next from the database, every wait ends,
 * and no write of before puts back old data or an account signed out meanwhile.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryLocks } from '#lib/testing/memoryStorage.ts';
import { pages, webkitDatabase } from '#lib/testing/webkitIndexedDb.ts';

let database: ReturnType<typeof webkitDatabase>;
let browser: ReturnType<typeof pages>;

const shown = vi.hoisted(() => [] as unknown[]);
vi.mock('#lib/ui/toast.svelte.ts', () => ({
	toast: { show: (toast: unknown) => shown.push(toast) }
}));
vi.mock('./accountSession.ts', () => ({
	AccountSession: {
		open: async () => ({ dispose() {}, close() {}, retire() {}, forgetRefusals() {} })
	}
}));

/** The crypto under way, which is real and no timer. */
const sealing = new Set<Promise<unknown>>();
for (const name of ['generateKey', 'encrypt', 'decrypt'] as const) {
	const real = crypto.subtle[name].bind(crypto.subtle) as (...args: unknown[]) => Promise<unknown>;
	const seen = (...args: unknown[]) => {
		const job = real(...args);
		sealing.add(job);
		const ended = () => void sealing.delete(job);
		job.then(ended, ended);
		return job;
	};
	Object.defineProperty(crypto.subtle, name, { value: seen, configurable: true, writable: true });
}
/** Until it has ended, with what follows from it. */
async function sealed() {
	do {
		await Promise.allSettled(sealing);
		await new Promise((next) => setImmediate(next));
	} while (sealing.size);
}
const real = { setTimeout, clearTimeout };
/** Until the modules the app imports are there: real time, of which a second of the clock takes 3 ms. */
async function imported() {
	let late: ReturnType<typeof setTimeout> | undefined;
	const limit = new Promise((_, fail) => {
		const error = new Error('A module the app imports is not there after 3 s of real time');
		late = real.setTimeout(() => fail(error), 3_000);
	});
	await Promise.race([vi.dynamicImportSettled(), limit]).finally(() => real.clearTimeout(late));
}
/**
 * Runs the timers and what waits on them: sealing (its crypto is no timer) and imports included. An
 * import is only waited for while no timer is pending: a start with one all along outruns it again.
 */
async function pass(ms: number) {
	for (let left = ms; left > 0; left -= 50) {
		await vi.advanceTimersByTimeAsync(Math.min(50, left));
		await sealed();
		if (vi.getTimerCount()) continue;
		await imported();
		await sealed();
		if (vi.getTimerCount()) continue;
		// Nothing more can come of the time that is left.
		vi.advanceTimersByTime(Math.max(0, left - 50));
		return;
	}
}
/** `promise`'s end within `ms`, or 'waiting'. */
async function within<T>(
	promise: Promise<T>,
	ms = 1000
): Promise<T | 'waiting' | { failed: string }> {
	let end: T | 'waiting' | { failed: string } = 'waiting';
	promise.then(
		(value) => (end = value),
		(error: Error) => (end = { failed: error.name })
	);
	await pass(ms);
	return end;
}
/**
 * `within`, for what has to end by then. Where it does not, the failure says what stood still and how
 * long it took to go on, on the clock and in real time: a wait of the app's own takes the clock.
 */
async function ended<T>(promise: Promise<T>, ms = 1000): Promise<T | { failed: string }> {
	const end = await within(promise, ms);
	if (end !== 'waiting') return end;
	const { held, pending } = await navigator.locks.query();
	const names = (locks: LockInfo[] = []) => locks.map(({ name }) => name).join(', ') || 'none';
	const stood =
		`${database.unfinished} transactions unfinished, ${sealing.size} crypto jobs, ` +
		`${vi.getTimerCount()} timers; locks held: ${names(held)}, waited for: ${names(pending)}`;
	const began = { clock: Date.now(), real: performance.now() };
	const passed = () => Date.now() - began.clock;
	let last: unknown;
	do last = await within(promise, 10);
	while (last === 'waiting' && passed() < 60_000 && (vi.getTimerCount() || database.unfinished));
	throw new Error(
		`Not ended in ${ms} ms: ${stood}. ${last === 'waiting' ? 'Nor' : 'It ended'} in ${passed()} ms ` +
			`more, ${Math.round(performance.now() - began.real)} ms of real time` +
			(last === 'waiting' && !vi.getTimerCount() ? ', and no timer is left to end it' : '')
	);
}

// The app is compiled as it is first imported, for longer than a test may take on a busy machine.
beforeAll(async () => {
	pages(webkitDatabase()).start();
	await import('./session.svelte.ts');
	vi.unstubAllGlobals();
}, 120_000);
beforeEach(() => {
	vi.useFakeTimers({
		toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date']
	});
	shown.length = 0;
	database = webkitDatabase();
	browser = pages(database);
	Object.defineProperty(navigator, 'locks', { value: memoryLocks(), configurable: true });
	vi.stubGlobal('BroadcastChannel', undefined);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
});

describe('a page left with reads under way', () => {
	it('leaves the database to the next page, and makes its reads when it is shown again', async () => {
		database.stores.meta.set('x', 1);
		const first = browser.start();
		const idb = await import('./idb.ts');
		await within(idb.idbGet('meta', 'x'));
		const reads = Promise.all([
			idb.idbGet('meta', 'x'),
			idb.idbEntries('vault', 'acct/'),
			idb.idbKeys('meta', '')
		]);
		await vi.advanceTimersByTimeAsync(0);
		expect(database.unfinished).toBe(3);
		browser.leave(first);
		expect(database.unfinished).toBe(0);

		browser.start();
		const next = await import('./idb.ts');
		expect(await within(next.idbGet('meta', 'x'))).toBe(1);
		await within(next.idbPut('meta', 'x', 2));

		browser.back(first);
		expect(await within(reads)).toEqual([2, [], ['x']]);
	});

	it('closes an open that answers after it was left, and opens again when shown', async () => {
		const first = browser.start();
		const idb = await import('./idb.ts');
		const read = idb.idbGet('meta', 'x');
		browser.leave(first, { hearing: true });
		await pass(1000);
		expect(first.closed).toBe(1);
		await pass(2_000);
		browser.back(first);
		expect(await within(read)).toBeUndefined();
		expect(first.opens).toBe(2);
		expect(await within(idb.idbVolatile())).toBe(false);
	});

	it('uses an open that answers once it is shown again', async () => {
		const first = browser.start();
		const idb = await import('./idb.ts');
		const read = idb.idbGet('meta', 'x');
		browser.leave(first);
		await pass(2_000);
		browser.back(first);
		expect(await within(read)).toBeUndefined();
		expect(first.opens).toBe(1);
	});

	it('loses no write it had begun', async () => {
		const first = browser.start();
		const idb = await import('./idb.ts');
		await within(idb.idbGet('meta', 'x'));
		const write = idb.idbPut('meta', 'x', 'kept');
		await vi.advanceTimersByTimeAsync(0);
		browser.leave(first);
		await pass(100);
		expect(database.stores.meta.get('x')).toBe('kept');
		browser.back(first);
		expect(await within(write)).toBeUndefined();
	});
});

describe('a page left with a Web Lock', () => {
	it('lets it go to the next page, held or waited for, and asks again when shown', async () => {
		const first = browser.start();
		const { withLock } = await import('./locks.ts');
		const order: string[] = [];
		let end!: () => void;
		const held = withLock('accounts', async () => {
			order.push('first');
			await new Promise<void>((done) => (end = done));
			return 'done';
		});
		const waited = withLock('accounts', async () => void order.push('second'));
		await pass(50);
		expect(order).toEqual(['first']);
		browser.leave(first);

		browser.start();
		const next = await import('./locks.ts');
		expect(
			await within(
				next.withLock('accounts', async () => 'had'),
				100
			)
		).toBe('had');
		expect(
			await within(
				next.singleFlight('accounts', async () => 'had'),
				100
			)
		).toBe('had');
		expect(order).toEqual(['first']);

		browser.back(first);
		end();
		expect(await within(held)).toBe('done');
		await within(waited);
		expect(order).toEqual(['first', 'second']);
	});

	it('tells what runs under it whether it still has it', async () => {
		const first = browser.start();
		const { withLock } = await import('./locks.ts');
		const seen: boolean[] = [];
		let end!: () => void;
		const held = withLock('x', async (holds) => {
			seen.push(holds());
			await new Promise<void>((done) => (end = done));
			seen.push(holds());
		});
		await pass(50);
		// Started all the same once the wait was over: without it.
		const late = withLock('x', async (holds) => void seen.push(holds()), {
			waitMs: 500,
			without: true
		});
		await within(late, 600);
		expect(seen).toEqual([true, false]);
		// Left and shown again: another page may have had it meanwhile.
		browser.leave(first);
		browser.back(first);
		end();
		await within(held);
		expect(seen).toEqual([true, false, false]);
	});

	it('leaves the sign-in and the tokens free, left as it starts', async () => {
		await seed('a');
		// Something to sweep: that is what a start asks for the lock for.
		database.stores.cache.set('acct/z/page', 1);
		const first = browser.start();
		const { session } = await import('./session.svelte.ts');
		void session.load();
		const holds = async () => (await navigator.locks.query()).held?.length === 1;
		for (let ms = 0; ms < 1000 && !(await holds()); ms++) await pass(1);
		expect(await holds()).toBe(true);
		browser.leave(first);
		browser.start();
		const { withLock, LOCK_WAIT_MS } = await import('./locks.ts');
		const { ACCOUNTS_LOCK } = await import('./orphans.ts');
		expect(
			await within(
				withLock(ACCOUNTS_LOCK, async () => 'had', { waitMs: LOCK_WAIT_MS }),
				100
			)
		).toBe('had');
	}, 60_000);

	it('left as it was given one, before hearing of it, holds up no start and no token for good', async () => {
		await seed('a');
		// No script can let go of such a lock: the page never hears it has it.
		for (const name of ['accounts', 'auth:a:moodleWeb'])
			void navigator.locks.request(`mybicocca:${name}`, () => new Promise(() => undefined));
		const asked = vi.spyOn(navigator.locks, 'request');
		browser.start();
		const { session } = await import('./session.svelte.ts');
		expect(await ended(session.load())).toBeUndefined();
		expect(await within(session.swept!)).toEqual([]);
		expect(asked).not.toHaveBeenCalled();
		const { singleFlight, RENEWAL_WAIT } = await import('./locks.ts');
		const renewed = singleFlight('auth:a:moodleWeb', async () => 'renewed');
		expect(await within(renewed, RENEWAL_WAIT.waitMs - 1_000)).toBe('waiting');
		expect(await within(renewed, 2_000)).toBe('renewed');
	});

	it('fails after the time given for a lock another page in view holds', async () => {
		browser.start();
		const { withLock } = await import('./locks.ts');
		let end!: () => void;
		const held = withLock('x', () => new Promise<void>((done) => (end = done)));
		expect(
			await within(
				withLock('x', async () => 'had', { waitMs: 500 }),
				600
			)
		).toEqual({
			failed: 'StorageNotAnswering'
		});
		end();
		await within(held);
		expect(
			await within(
				withLock('x', async () => 'had', { waitMs: 500 }),
				600
			)
		).toBe('had');
	});
});

describe('a transaction that gets no answer', () => {
	it('is given up on, a read and a write alike, and the page hears when the storage answers', async () => {
		browser.start();
		const idb = await import('./idb.ts');
		await within(idb.idbGet('meta', 'x'));
		database.setSilent(true);
		const read = within(idb.idbGet('meta', 'x'), idb.OPEN_TIMEOUT_MS + 100);
		expect(await read).toEqual({ failed: 'StorageNotAnswering' });
		const write = within(idb.idbPut('meta', 'x', 1), idb.OPEN_TIMEOUT_MS + 100);
		expect(await write).toEqual({ failed: 'StorageNotAnswering' });
		expect(await within(idb.storageAnswered())).toBe('waiting');
		database.setSilent(false);
		expect(await within(idb.storageAnswered())).toBeUndefined();
		// Made late all the same: nobody may count on it not having been.
		expect(database.stores.meta.get('x')).toBe(1);
	});

	it('ends a start in 8 s, however many waits it has', async () => {
		browser.start();
		const idb = await import('./idb.ts');
		await within(idb.idbGet('meta', 'x'));
		database.setSilent(true);
		const began = Date.now();
		const started = idb.limitStart();
		for (let i = 0; i < 3; i++) await within(idb.idbGet('meta', 'x'), 4_050 >> (i * 3));
		started();
		expect(Date.now() - began).toBeLessThan(idb.START_TIMEOUT_MS + 1_000);
	});

	it('is asked again when a page that was left with the message is shown again', async () => {
		const first = browser.start();
		const idb = await import('./idb.ts');
		await within(idb.idbGet('meta', 'x'));
		database.setSilent(true);
		await within(idb.idbGet('meta', 'x'), idb.OPEN_TIMEOUT_MS + 100);
		const answered = idb.storageAnswered();
		browser.leave(first);
		database.setSilent(false);
		expect(await within(answered)).toBe('waiting');
		browser.back(first);
		expect(await within(answered)).toBeUndefined();
	});

	it('shows the message instead of a blank page', async () => {
		browser.start();
		database.setSilent(true);
		const { session } = await import('./session.svelte.ts');
		const { START_TIMEOUT_MS } = await import('./idb.ts');
		expect(await ended(session.load(), START_TIMEOUT_MS)).toBeUndefined();
		expect(session.storageNotAnswering).toBe(true);
		expect(session.loaded).toBe(false);
	}, 60_000);

	it('ends in the message when every write throws, with one reload and no loop', async () => {
		// An account whose key is gone: its start makes another, the first write of a start.
		await seed('a');
		database.stores.keys.clear();
		database.failCommits(true);
		const kept = new Map<string, string>();
		const storage = {
			getItem: (key: string) => kept.get(key) ?? null,
			setItem: (key: string, value: string) => void kept.set(key, value)
		};
		const goOn = vi.fn(async () => undefined);
		const reload = vi.fn();
		for (const end of ['reloaded', 'stays']) {
			database.stores.keys.clear();
			browser.start();
			const { session } = await import('./session.svelte.ts');
			expect(await ended(session.load())).toBeUndefined();
			expect(session.storageNotAnswering).toBe(true);
			const { storageAnswered } = await import('./idb.ts');
			const { resumeWhenStorageAnswers } = await import('./storageResume.ts');
			// As the page with the message does (routes/+error.svelte).
			const resumed = resumeWhenStorageAnswers({
				answered: storageAnswered,
				retry: () => {
					database.stores.keys.clear();
					return session.retryLoad();
				},
				goOn,
				reload,
				storage
			});
			expect(await within(resumed)).toBe(end);
			expect(session.storageNotAnswering).toBe(true);
		}
		expect(reload).toHaveBeenCalledOnce();
		expect(goOn).not.toHaveBeenCalled();
	}, 60_000);

	it('starts signed out from a first start cut off after its first write, the key', async () => {
		browser.start();
		const { seal } = await import('./vault.ts');
		await within(seal('x'));
		expect(database.stores.keys.size).toBe(1);
		expect(database.stores.vault.size + database.stores.meta.size).toBe(0);
		browser.start();
		const { session } = await import('./session.svelte.ts');
		expect(await ended(session.load())).toBeUndefined();
		expect(session).toMatchObject({ loaded: true, storageNotAnswering: false, accounts: [] });
		const { vault } = await import('./vault.ts');
		await within(vault.set('acct/a/account', { id: 'a' }));
		expect(await within(vault.get('acct/a/account'))).toEqual({ id: 'a' });
	});
});

describe('a write of before the page was put aside', () => {
	it('is not made on the way back, over what another page wrote', async () => {
		const first = browser.start();
		const idb = await import('./idb.ts');
		await within(idb.idbGet('meta', 'x'));
		const since = idb.visit();
		browser.leave(first);
		browser.start();
		await within((await import('./idb.ts')).idbPut('meta', 'x', 'newer'));
		browser.back(first);
		expect(await within(idb.idbPut('meta', 'x', 'old', since))).toEqual({
			failed: 'StorageNotAnswering'
		});
		expect(database.stores.meta.get('x')).toBe('newer');
		expect(await within(idb.idbPut('meta', 'x', 'newest'))).toBeUndefined();
	});

	it('is not made again when the browser dropped it meanwhile', async () => {
		const first = browser.start();
		const idb = await import('./idb.ts');
		await within(idb.idbGet('meta', 'x'));
		database.setSilent(true);
		const write = idb.idbPut('meta', 'x', 'old');
		await vi.advanceTimersByTimeAsync(0);
		browser.leave(first);
		database.drop(first);
		database.setSilent(false);
		browser.start();
		await within((await import('./idb.ts')).idbPut('meta', 'x', 'newer'));
		browser.back(first);
		expect(await within(write)).toEqual({ failed: 'StorageNotAnswering' });
		expect(database.stores.meta.get('x')).toBe('newer');
	});

	it('never puts its own vault key over the one another page made', async () => {
		const first = browser.start();
		const { vault } = await import('./vault.ts');
		const { idbGet } = await import('./idb.ts');
		await within(idbGet('meta', 'x'));
		let generated!: () => void;
		const real = crypto.subtle.generateKey.bind(crypto.subtle);
		const slow = vi.spyOn(crypto.subtle, 'generateKey').mockImplementationOnce((async (
			...args: Parameters<typeof real>
		) => {
			await new Promise<void>((done) => (generated = done));
			return real(...args);
		}) as never);
		const old = vault.set('handoff/a/progress', 'old');
		old.catch(() => undefined);
		await vi.waitFor(async () => {
			await vi.advanceTimersByTimeAsync(10);
			expect(slow).toHaveBeenCalled();
		});
		browser.leave(first);
		browser.start();
		const next = await import('./vault.ts');
		await within(next.vault.set('acct/a/account', { id: 'a' }));
		browser.back(first);
		generated();
		expect(await within(old)).toEqual({ failed: 'StorageNotAnswering' });
		expect(await within(vault.get('acct/a/account'))).toEqual({ id: 'a' });
	});
});

/** Accounts signed in, `a` in use. */
async function seed(...accounts: string[]) {
	browser.start();
	const { vault } = await import('./vault.ts');
	for (const [i, id] of accounts.entries()) {
		await ended(
			vault.set(`acct/${id}/account`, {
				id,
				username: id,
				careers: [],
				lastUsedAt: 10 - i,
				lastSyncedAt: Date.now()
			})
		);
		await ended(
			vault.set(`acct/${id}/secrets`, { password: id, wsToken: 'made-up', privateToken: 'made-up' })
		);
	}
	database.stores.meta.set('activeAccountId', accounts[0]);
}
async function start() {
	const page = browser.start();
	const { session } = await import('./session.svelte.ts');
	const { accountStore } = await import('./accountStore.ts');
	const records = await import('./storedRecord.ts');
	// Its modules compile on first import, in real time.
	await vi.waitFor(async () => {
		void session.load();
		await vi.advanceTimersByTimeAsync(20);
		expect(session.loaded).toBe(true);
	}, 30_000);
	return { page, session, accountStore, ...records };
}
const under = (prefix: string) =>
	[...database.stores.vault.keys(), ...database.stores.cache.keys()].filter((key) =>
		key.startsWith(prefix)
	);

describe('a write over a record', () => {
	it('is made while the record is there, and gives way as the page is left', async () => {
		const page = browser.start();
		const idb = await import('./idb.ts');
		await within(idb.idbPut('meta', 'x', 'old'));
		expect(await within(idb.idbReplace('meta', 'x', 'new'))).toBe(true);
		expect(await within(idb.idbReplace('meta', 'y', 'new'))).toBe(false);
		expect(database.stores.meta).toEqual(new Map([['x', 'new']]));

		const late = idb.idbReplace('meta', 'x', 'late');
		late.catch(() => undefined);
		browser.leave(page);
		browser.start();
		expect(await within((await import('./idb.ts')).idbGet('meta', 'x'))).toBe('new');
		browser.back(page);
		expect(await within(late)).toEqual({ failed: 'StorageNotAnswering' });
	});
});

describe('an account signed out while the page was put aside', () => {
	it('is not brought back by anything the page still does once shown again', async () => {
		await seed('a', 'b');
		const first = await start();
		expect(first.session.activeId).toBe('a');
		const record = new first.StoredRecord<string[]>('acct/a/-/elearning.favourites');
		await within(record.load());
		// A token renewed, a star and a switch under way as the page is left.
		const token = first.accountStore.updateSecrets('a', (secrets) => ({
			...secrets,
			wsToken: 't'
		}));
		const star = record.change((stored) => [...(stored ?? []), 'star']);
		const change = first.session.switchAccount('a');
		for (const doing of [token, star, change]) doing.catch(() => undefined);
		browser.leave(first.page);

		const next = await start();
		await within(next.session.signOut('a'), 3000);
		expect(under('acct/a/')).toEqual([]);

		browser.back(first.page);
		// And what it begins at once, before it knows.
		const late = [
			first.accountStore.updateSecrets('a', (secrets) => ({ ...secrets, wsToken: 'u' })),
			first.accountStore.saveJar('a', 'moodleWeb', []),
			record.change((stored) => [...(stored ?? []), 'late'])
		];
		for (const doing of late) doing.catch(() => undefined);
		await pass(12_000);
		expect(under('acct/a/')).toEqual([]);
		expect(first.session.accounts.map(({ id }) => id)).toEqual(['b']);
		expect(first.session.activeId).toBe('b');
	}, 60_000);

	it('is not brought back in part after a sign-out that got no answer and was made late', async () => {
		await seed('a', 'b');
		const { session, accountStore } = await start();
		database.setSilent(true);
		expect(await within(session.signOut('a'), 12_000)).toEqual({ failed: 'StorageNotAnswering' });
		expect(session.accounts.map(({ id }) => id)).toEqual(['a', 'b']);
		// A token renewed in the meantime, written after the wipe.
		const token = accountStore.updateSecrets('a', (secrets) => ({ ...secrets, wsToken: 't' }));
		token.catch(() => undefined);
		database.setSilent(false);
		await pass(12_000);
		expect(under('acct/a/')).toEqual([]);
		expect(session.accounts.map(({ id }) => id)).toEqual(['b']);
	}, 60_000);

	it('keeps an account that another page changed as that page left it', async () => {
		await seed('a', 'b');
		const first = await start();
		browser.leave(first.page);
		const next = await start();
		const { vault } = await import('./vault.ts');
		await within(
			vault.set('acct/b/account', { id: 'b', username: 'renamed', careers: [], lastUsedAt: 1 })
		);
		expect(next.session.accounts).toHaveLength(2);
		browser.back(first.page);
		await within(first.session.switchAccount('b'), 2000);
		const { vault: own } = await import('./vault.ts');
		expect(await within(own.get('acct/b/account'))).toMatchObject({ username: 'renamed' });
	}, 60_000);
});

describe("a record's change whose write got no answer", () => {
	const favourites = async () => {
		const page = browser.start();
		const { StoredRecord, RETRY_WRITE_MS } = await import('./storedRecord.ts');
		const seen: unknown[] = [];
		const unsaved = vi.fn();
		const record = new StoredRecord<string[]>('list', {
			encrypted: false,
			onread: (value) => seen.push(value),
			onunsaved: unsaved
		});
		await within(record.load());
		return { page, record, seen, unsaved, RETRY_WRITE_MS };
	};
	const stored = async () => {
		const { idbPersistence } = await import('./queryStore.ts');
		return ((await within(idbPersistence.read('list', false))) as { data: unknown }).data;
	};

	it('is not made twice when it was made after all, and is told as not saved until then', async () => {
		const own = await favourites();
		database.setSilent(true);
		const change = own.record.change((list) => [...(list ?? []), 'a']);
		// The read before the write got no answer: nothing was tried yet.
		await within(change, 4_100);
		expect(own.unsaved).toHaveBeenCalledTimes(1);
		database.setSilent(false);
		await pass(12_000);
		expect(await stored()).toEqual(['a']);
		expect(own.unsaved).toHaveBeenCalledTimes(1);
	});

	it('is told again for a later one, once what the screen shows is what is stored', async () => {
		const own = await favourites();
		for (const [i, course] of ['a', 'b'].entries()) {
			// The read and the lock pass, the write gets no answer and is made late.
			const change = own.record.change((list) => [...(list ?? []), course]);
			await vi.advanceTimersByTimeAsync(1);
			database.holdWrites(true);
			await within(change, 4_200);
			expect(own.unsaved).toHaveBeenCalledTimes(i + 1);
			database.holdWrites(false);
			await pass(12_000);
			expect(own.seen.at(-1)).toEqual(await stored());
		}
		expect(await stored()).toEqual(['a', 'b']);
	});

	it('is kept with one made while it was being written, as the page was left', async () => {
		const own = await favourites();
		const first = own.record.change((list) => [...(list ?? []), 'first']);
		await vi.waitFor(async () => {
			await vi.advanceTimersByTimeAsync(1);
			expect(database.stores.cache.size).toBe(1);
		});
		const second = own.record.change((list) => [...(list ?? []), 'second']);
		browser.leave(own.page);
		await pass(500);
		browser.back(own.page);
		await pass(12_000);
		await Promise.all([first, second]);
		expect(await stored()).toEqual(['first', 'second']);
	});

	it('gives way to a newer one, and the screen shows that', async () => {
		const own = await favourites();
		// The write alone gets no answer, and is dropped by the browser while the page is aside.
		const change = own.record.change(() => ['old']);
		await vi.waitFor(async () => {
			await vi.advanceTimersByTimeAsync(1);
			expect(database.stores.cache.size + database.unfinished).toBeGreaterThan(0);
		});
		database.setSilent(true);
		await pass(4_200);
		await within(change, 100);
		browser.leave(own.page);
		database.drop(own.page);
		database.setSilent(false);
		await pass(1000);
		const next = await favourites();
		await within(next.record.change(() => ['newer']));
		browser.leave(next.page);
		browser.back(own.page);
		await pass(12_000);
		browser.start();
		expect(await stored()).toEqual(['newer']);
		expect(own.seen.at(-1)).toEqual(['newer']);
		expect(own.unsaved).toHaveBeenCalledTimes(1);
	});
});
