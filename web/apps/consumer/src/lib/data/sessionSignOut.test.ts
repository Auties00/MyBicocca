/*
 * Signing out (session.svelte.ts over the real accountStore, vault, cache and accountWrites, on
 * IndexedDB in memory): the vault part goes first, and once it is gone the sign-out is done; if it
 * cannot go, nothing else is touched. No write under way or to come puts back what went, and what
 * stays behind is swept at the next start, the student told once.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Secrets } from './accountStore.ts';
import { memoryLocks, memoryStorage, resetMemoryStorage } from '#lib/testing/memoryStorage.ts';

const shown = vi.hoisted(() => [] as unknown[]);
vi.mock('#lib/data/idb.ts', async (original) => ({
	...(await original<typeof import('#lib/data/idb.ts')>()),
	...(await import('#lib/testing/memoryStorage.ts')).memoryIdb()
}));
vi.mock('#lib/ui/toast.svelte.ts', () => ({
	toast: { show: (toast: unknown) => shown.push(toast) }
}));
vi.mock('./accountSession.ts', () => ({
	AccountSession: {
		open: async () => ({ dispose() {}, close() {}, retire() {}, forgetRefusals() {} })
	}
}));

const storage = memoryStorage();
const notAnswering = async () => new (await import('./idb.ts')).StorageNotAnswering();
const keys = (store: 'vault' | 'cache' | 'keys', prefix = '') =>
	[...storage.stores[store].keys()].filter((key) => key.startsWith(prefix)).sort();
const ids = (accounts: readonly { id: string }[]) => accounts.map((account) => account.id);

/** Accounts `a` and `b`, with secrets and a cached page each; `a` in use. */
async function seed(...accounts: string[]) {
	vi.resetModules();
	const { vault } = await import('./vault.ts');
	for (const [i, id] of accounts.entries()) {
		await vault.set(`acct/${id}/account`, { id, username: id, careers: [], lastUsedAt: 10 - i });
		await vault.set(`acct/${id}/secrets`, {
			password: id,
			wsToken: 'made-up',
			privateToken: 'made-up'
		});
		storage.stores.cache.set(`acct/${id}/-/grades`, { updatedAt: 1, plain: '[]' });
	}
	storage.stores.meta.set('activeAccountId', accounts[0] ?? null);
}

/** The app started afresh (modules loaded again over the same storage). */
async function start() {
	vi.resetModules();
	const { session } = await import('./session.svelte.ts');
	await session.load();
	return session;
}

beforeEach(() => {
	resetMemoryStorage();
	shown.length = 0;
	Object.defineProperty(navigator, 'locks', { value: memoryLocks(), configurable: true });
	// The query cache keeps pages on disk only where there is an IndexedDB (its functions are the
	// memory ones above).
	vi.stubGlobal('indexedDB', {});
});

describe('signing out', () => {
	it('fails, nothing touched, when the vault part cannot be removed', async () => {
		await seed('a');
		const session = await start();
		const error = await notAnswering();
		storage.fail['deletePrefix:vault'] = () => error;
		await expect(session.signOut('a')).rejects.toBe(error);
		expect(ids(session.accounts)).toEqual(['a']);
		expect(keys('vault', 'acct/a/')).toEqual(['acct/a/account', 'acct/a/secrets']);
		expect(keys('cache', 'acct/a/')).toEqual(['acct/a/-/grades']);
		expect(storage.stores.meta.get('activeAccountId')).toBe('a');
	}, 60_000);

	it('is done once the vault part is gone, the mark silent: the other account opens, the other tabs are told', async () => {
		await seed('a', 'b');
		const session = await start();
		const told: unknown[] = [];
		const tabs = new BroadcastChannel('mybicocca-session');
		tabs.onmessage = (event) => told.push(event.data);
		const error = await notAnswering();
		storage.fail['put:meta'] = () => error;
		await expect(session.signOut('a')).resolves.toBeUndefined();
		expect(keys('vault', 'acct/a/')).toEqual([]);
		expect(ids(session.accounts)).toEqual(['b']);
		expect(session.activeId).toBe('b');
		await vi.waitFor(() => expect(told).toEqual(['changed']));
		tabs.close();
		// The next start passes over the mark, which still names `a`.
		storage.fail = {};
		expect((await start()).activeId).toBe('b');
	}, 60_000);

	it('is done when the cached pages will not go: the student is told once, the next start sweeps them', async () => {
		await seed('a', 'b');
		const session = await start();
		storage.fail['deletePrefix:cache'] = () => new Error('Internal error opening database');
		storage.fail['delete:cache'] = () => new Error('Internal error opening database');
		await expect(session.signOut('a')).resolves.toBeUndefined();
		expect(keys('vault', 'acct/a/')).toEqual([]);
		expect(keys('cache', 'acct/a/')).toEqual(['acct/a/-/grades']);
		expect(shown).toHaveLength(1);
		expect(shown[0]).toMatchObject({ tone: 'info' });
		expect(JSON.stringify(shown[0])).toMatch(/signed out|uscito/i);
		storage.fail = {};
		const next = await start();
		expect(await next.swept).toEqual(['a']);
		expect(keys('cache', 'acct/a/')).toEqual([]);
		expect(keys('cache', 'acct/b/')).toEqual(['acct/b/-/grades']);
	}, 60_000);

	it('lets no save under way put the account back', async () => {
		await seed('a', 'b');
		const session = await start();
		let open!: () => void;
		storage.gate['put:vault'] = new Promise((done) => (open = done));
		const switching = session.switchAccount('a').catch(() => undefined);
		const signingOut = session.signOut('a');
		await new Promise((done) => setTimeout(done, 20));
		open();
		await signingOut;
		await switching;
		expect(keys('vault', 'acct/a/')).toEqual([]);
		expect(ids(session.accounts)).toEqual(['b']);
	}, 60_000);

	it('lets no token renewed or page fetched afterwards write the account back', async () => {
		await seed('a', 'b');
		const session = await start();
		await session.signOut('a');
		const { accountStore } = await import('./accountStore.ts');
		const { idbPersistence } = await import('./queryStore.ts');
		await accountStore.updateSecrets('a', (secrets) => ({ ...secrets, wsToken: 'late' }));
		await accountStore.saveJar('a', 'moodleWeb', []);
		await idbPersistence.write('acct/a/-/late', { data: 1, updatedAt: 1 }, true);
		expect(keys('vault', 'acct/a/')).toEqual([]);
		expect(keys('cache', 'acct/a/')).toEqual([]);
	}, 60_000);

	it('waits for a page still being sealed and refuses one fetched while the vault part goes', async () => {
		await seed('a', 'b');
		const session = await start();
		const { idbPersistence } = await import('./queryStore.ts');
		let sealed!: () => void;
		storage.gate['put:cache'] = new Promise((done) => (sealed = done));
		const sealing = idbPersistence.write('acct/a/-/sealing', { data: 1, updatedAt: 1 }, true);
		let wiped!: () => void;
		storage.gate['deletePrefix:vault'] = new Promise((done) => (wiped = done));
		const signingOut = session.signOut('a');
		await new Promise((done) => setTimeout(done, 20));
		sealed();
		await sealing;
		await new Promise((done) => setTimeout(done, 20));
		const fetched = idbPersistence.write('acct/a/-/fetched', { data: 2, updatedAt: 2 }, true);
		wiped();
		await Promise.all([signingOut, fetched]);
		expect(keys('cache', 'acct/a/')).toEqual([]);
	}, 60_000);

	it('waits 5 s at most for a write that never ends', async () => {
		await seed('a', 'b');
		const session = await start();
		storage.gate['put:vault'] = new Promise(() => undefined);
		void session.switchAccount('a').catch(() => undefined);
		await new Promise((done) => setTimeout(done, 20));
		const started = Date.now();
		await session.signOut('a');
		expect(Date.now() - started).toBeLessThan(8000);
		expect(keys('vault', 'acct/a/')).toEqual([]);
	}, 60_000);

	it('fails, saying so, when the vault part gets no answer in 5 s', async () => {
		await seed('a');
		const session = await start();
		storage.gate['deletePrefix:vault'] = new Promise(() => undefined);
		const started = Date.now();
		await expect(session.signOut('a')).rejects.toThrow();
		expect(Date.now() - started).toBeLessThan(8000);
		expect(ids(session.accounts)).toEqual(['a']);
	}, 60_000);

	it('says another tab gives no answer where the worker counts one that did not answer, and only there', async () => {
		/* A worker that counts `others` other tabs of the app. */
		const worker = (others: number) =>
			vi.stubGlobal('navigator', {
				...navigator,
				locks: navigator.locks,
				serviceWorker: {
					controller: {
						postMessage: (_: unknown, [port]: MessagePort[]) => port!.postMessage(others)
					}
				}
			});
		/* A channel of this test's own: the sessions of earlier tests, still listening, are no tabs of it. */
		const bus = () => {
			const open = new Set<{ name: string; onmessage: ((event: MessageEvent) => void) | null }>();
			return class {
				onmessage: ((event: MessageEvent) => void) | null = null;
				constructor(readonly name: string) {
					open.add(this);
				}
				postMessage(data: unknown) {
					for (const other of open)
						if (other !== this && other.name === this.name)
							queueMicrotask(() => other.onmessage?.(new MessageEvent('message', { data })));
				}
				close() {
					open.delete(this);
				}
			};
		};
		for (const [others, answers, name] of [
			[1, false, 'AnotherTabSilent'],
			[1, true, 'StorageNotAnswering'],
			[0, false, 'StorageNotAnswering']
		] as const) {
			resetMemoryStorage();
			vi.stubGlobal('BroadcastChannel', bus());
			await seed('a');
			const session = await start();
			worker(others);
			/* The other tab, where it answers. */
			if (answers) {
				const other = new BroadcastChannel('mybicocca-session');
				other.onmessage = ({ data }: MessageEvent<{ type?: string; from?: string }>) => {
					if (data?.type === 'ping')
						other.postMessage({ type: 'pong', to: data.from, from: 'other' });
				};
			}
			storage.gate['deletePrefix:vault'] = new Promise(() => undefined);
			const failed = await session.signOut('a').then(
				() => undefined,
				(error: unknown) => error
			);
			expect((failed as Error | undefined)?.name).toBe(name);
			/* Either way the account stays: nothing claims it was removed. */
			expect(ids(session.accounts)).toEqual(['a']);
			vi.unstubAllGlobals();
			vi.stubGlobal('indexedDB', {});
			Object.defineProperty(navigator, 'locks', { value: memoryLocks(), configurable: true });
		}
	}, 60_000);

	it('is done after all where the vault part ends while the other tabs are asked', async () => {
		await seed('a', 'b');
		const session = await start();
		/* Past the 5 s, inside the moment the other tabs are asked (no worker here: about 1 s). */
		storage.gate['deletePrefix:vault'] = new Promise((resolve) => setTimeout(resolve, 5500));
		await session.signOut('a');
		expect(ids(session.accounts)).toEqual(['b']);
	}, 60_000);

	it('is done in 5 s when the cached pages never go: told once, left for the sweep', async () => {
		await seed('a', 'b');
		const session = await start();
		storage.gate['deletePrefix:cache'] = new Promise(() => undefined);
		const started = Date.now();
		await session.signOut('a');
		expect(Date.now() - started).toBeLessThan(8000);
		expect(ids(session.accounts)).toEqual(['b']);
		expect(shown).toHaveLength(1);
	}, 60_000);

	it('is done in time when a favourites write under way never ends', async () => {
		await seed('a', 'b');
		const session = await start();
		const { StoredRecord } = await import('./storedRecord.ts');
		const record = new StoredRecord<string[]>('acct/a/-/elearning.favourites');
		await record.load();
		storage.gate['put:cache'] = new Promise(() => undefined);
		void record.change(() => ['star']);
		await new Promise((done) => setTimeout(done, 20));
		const started = Date.now();
		await session.signOut('a');
		expect(Date.now() - started).toBeLessThan(15000);
		expect(ids(session.accounts)).toEqual(['b']);
	}, 60_000);
});

describe('what is kept for an account', () => {
	it('is none for one that is not here, and an update writes none', async () => {
		await seed('a');
		const { accountStore } = await import('./accountStore.ts');
		const update = vi.fn((secrets: Secrets) => ({ ...secrets, wsToken: 'late' }));
		await accountStore.updateSecrets('gone', update);
		expect(update).not.toHaveBeenCalled();
		expect(await accountStore.secrets('gone')).toBeUndefined();
		expect(keys('vault', 'acct/gone/')).toEqual([]);
		// One signing in for the first time has nothing kept either: that is written.
		const made = { password: 'made-up', wsToken: 'made-up', privateToken: 'made-up' };
		await accountStore.signInSecrets('new', (current) => ({ ...current, ...made }));
		expect(await accountStore.secrets('new')).toEqual(made);
	});

	it('loses no write of several at once', async () => {
		await seed('a');
		const { accountStore } = await import('./accountStore.ts');
		await Promise.all([
			accountStore.updateSecrets('a', (secrets) => ({ ...secrets, wsToken: 'w' })),
			accountStore.updateSecrets('a', (secrets) => ({ ...secrets, compassToken: 'c' }))
		]);
		expect(await accountStore.secrets('a')).toEqual({
			password: 'a',
			wsToken: 'w',
			privateToken: 'made-up',
			compassToken: 'c'
		});
	});
});

describe('the sweep at a start', () => {
	it('runs only once the accounts were read: never on storage that gives no answer', async () => {
		await seed('a');
		storage.stores.cache.set('acct/z/-/grades', { updatedAt: 1, plain: '[]' });
		const error = await notAnswering();
		storage.fail['entries:vault'] = () => error;
		const silent = await start();
		expect(silent.storageNotAnswering).toBe(true);
		expect(silent.swept).toBeUndefined();
		storage.fail = {};
		expect(keys('cache', 'acct/z/')).toEqual(['acct/z/-/grades']);
	}, 60_000);

	it('never on storage in memory only', async () => {
		await seed('a');
		storage.stores.cache.set('acct/z/-/grades', { updatedAt: 1, plain: '[]' });
		storage.volatile = true;
		const session = await start();
		expect(session.swept).toBeUndefined();
		expect(keys('cache', 'acct/z/')).toEqual(['acct/z/-/grades']);
	}, 60_000);

	it('says that the browser refused its storage and this tab keeps it in memory, so the PIN is not forgotten on it', async () => {
		storage.volatile = true;
		const session = await start();
		expect(session.loaded).toBe(true);
		expect(session.storageInMemory).toBe(true);
	}, 60_000);
});

describe('a sign-in whose save the storage does not answer', () => {
	const typed = {
		esse3: {
			username: 'n@campus.unimib.it',
			password: 'pw',
			user: { userId: 'n', firstName: 'n', lastName: 'n', personId: 1, fiscalCode: '' },
			careers: [],
			esse3Jwt: 'jwt'
		} as never,
		elearning: { learning: { userId: 1 } as never, wsToken: 'ws', privateToken: 'pt' },
		accountId: 'n-id',
		affluences: { email: 'n@campus.unimib.it', authToken: 'library' },
		compassToken: 'compass',
		coffeecApp: { accessToken: 'coffee' } as never
	};
	/** One account, with what was linked before the first press, here and at the next start. */
	async function keptWhole() {
		for (const session of [(await import('./session.svelte.ts')).session, await start()]) {
			expect(ids(session.accounts)).toEqual(['n-id']);
			expect(session.activeId).toBe('n-id');
		}
		expect(keys('vault', 'acct/').filter((key) => key.endsWith('/account'))).toHaveLength(1);
		const { vault } = await import('./vault.ts');
		expect(await vault.get<Secrets>('acct/n-id/secrets')).toMatchObject({
			password: 'pw',
			privateToken: 'pt',
			compassToken: 'compass',
			coffeecApp: { accessToken: 'coffee' }
		});
		expect(await vault.get('acct/n-id/library')).toMatchObject({
			email: 'n@campus.unimib.it',
			authToken: 'library'
		});
	}

	it('is made by the press that is answered, however many were not', async () => {
		const session = await start();
		const error = await notAnswering();
		storage.fail['put:vault'] = () => error;
		for (let press = 0; press < 2; press++) {
			await expect(session.completeOnboarding(typed)).rejects.toBe(error);
			expect(session.accounts).toEqual([]);
		}
		storage.fail = {};
		await session.completeOnboarding(typed);
		await keptWhole();
	}, 60_000);

	it('stays one account when the writes given up on land after all, before the next press', async () => {
		const session = await start();
		const error = await notAnswering();
		// All but the last write were made: the account is there, the page was told nothing of it.
		storage.fail['put:meta'] = () => error;
		await session.completeOnboarding(typed).catch(() => undefined);
		storage.fail = {};
		await session.completeOnboarding(typed);
		await keptWhole();
	}, 60_000);
});

describe('a mark written late', () => {
	it('never sets the account in use back over a sign-in made since', async () => {
		await seed('a');
		const session = await start();
		let late!: () => void;
		storage.gate['put:meta'] = new Promise((done) => (late = done));
		await session.signOut('a');
		expect(session.activeId).toBeNull();
		delete storage.gate['put:meta'];
		await session.completeOnboarding({
			esse3: {
				username: 'n@campus.unimib.it',
				password: 'pw',
				user: { userId: 'n', firstName: 'n', lastName: 'n', personId: 1, fiscalCode: '' },
				careers: [],
				esse3Jwt: 'jwt'
			} as never,
			elearning: {
				learning: { userId: 1 } as never,
				wsToken: 'ws',
				privateToken: 'pt'
			},
			accountId: 'n-id'
		});
		expect(session.activeId).toBe('n-id');
		late();
		await new Promise((done) => setTimeout(done, 50));
		expect(session.activeId).toBe('n-id');
	}, 60_000);
});
