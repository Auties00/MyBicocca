/*
 * Signing in again, and what the app shows of it (session.svelte.ts over the real accountStore, vault and
 * locks, on storage in memory): a typed password goes out once, whatever is pressed and in however many
 * tabs; a sign-in that ended is asked for once; accounts without all their keys go, with what is theirs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryLocks, memoryStorage, resetMemoryStorage } from '#lib/testing/memoryStorage.ts';

vi.mock('#lib/data/idb.ts', async (original) => ({
	...(await original<typeof import('#lib/data/idb.ts')>()),
	...(await import('#lib/testing/memoryStorage.ts')).memoryIdb()
}));
vi.mock('#lib/ui/toast.svelte.ts', () => ({ toast: { show: vi.fn(), success: vi.fn() } }));

const esse3 = vi.hoisted(() => ({ sent: [] as string[], right: 'new', wait: 0 }));
vi.mock('./signIn.ts', () => ({
	verifyEsse3SignIn: async (_transport: unknown, username: string, password: string) => {
		esse3.sent.push(password);
		await new Promise((done) => setTimeout(done, esse3.wait));
		return password === esse3.right
			? {
					ok: true,
					session: {
						username,
						password,
						user: { userId: 'u', firstName: 'n', lastName: 'n', personId: 1, fiscalCode: '' },
						careers: [],
						esse3Jwt: { jwt: 'made-up', expiresAt: 0 }
					}
				}
			: { ok: false, reason: 'bad_credentials' };
	},
	verifyMoodleTokens: async (_transport: unknown, tokens: object) => ({
		ok: true,
		session: { ...tokens, learning: null }
	})
}));

/** What each opened account session would call when a service ends the sign-in. */
const opened = new Map<string, Array<(service: 'esse3' | 'moodle') => void>>();
/** Told that what was refused before is of no matter. */
const forgetRefusals = vi.fn();

/**
 * Account sessions that ask nothing of any service. Not by `vi.mock`: the session imports the module twice
 * at once, and Vitest then hands it the real one.
 */
async function standIns() {
	const { AccountSession } = await import('./accountSession.ts');
	vi.spyOn(AccountSession, 'open').mockImplementation(async ({ account, onReauthRequired }) => {
		const { id } = account();
		opened.set(id, [...(opened.get(id) ?? []), onReauthRequired]);
		return { retire() {}, forgetRefusals } as unknown as Awaited<
			ReturnType<typeof AccountSession.open>
		>;
	});
}

/** `localStorage` for a test: its keys are its own, as a browser's are. */
function localStorageStub() {
	const methods = {
		getItem(key: string) {
			return (this as unknown as Record<string, string>)[key] ?? null;
		},
		setItem(key: string, value: string) {
			(this as unknown as Record<string, string>)[key] = value;
		},
		removeItem(key: string) {
			delete (this as unknown as Record<string, string>)[key];
		}
	};
	return Object.create(methods) as Storage;
}

const storage = memoryStorage();
const keys = (store: 'vault' | 'cache', start = '') =>
	[...storage.stores[store].keys()].filter((key) => key.startsWith(start)).sort();

const ENDED = { at: 1, tries: 2, ended: true };

async function seed(secrets: Record<string, object>) {
	vi.resetModules();
	const { vault } = await import('./vault.ts');
	let lastUsedAt = 100;
	for (const [id, own] of Object.entries(secrets)) {
		await vault.set(`acct/${id}/account`, {
			id,
			username: id,
			displayName: id,
			careers: [],
			lastUsedAt: lastUsedAt--
		});
		await vault.set(`acct/${id}/secrets`, own);
		storage.stores.cache.set(`acct/${id}/-/grades`, { updatedAt: 1, plain: '[]' });
	}
	storage.stores.meta.set('activeAccountId', Object.keys(secrets)[0]);
}
const complete = { password: 'old', wsToken: 'key', privateToken: 'private' };

/** A tab: modules of its own over the shared storage. */
async function tab() {
	vi.resetModules();
	await standIns();
	const { session } = await import('./session.svelte.ts');
	await session.load();
	const { accountStore } = await import('./accountStore.ts');
	return { session, accountStore };
}

beforeEach(() => {
	resetMemoryStorage();
	vi.stubGlobal('localStorage', localStorageStub());
	esse3.sent = [];
	esse3.wait = 20;
	opened.clear();
	forgetRefusals.mockClear();
	Object.defineProperty(navigator, 'locks', { value: memoryLocks(), configurable: true });
	vi.stubGlobal('indexedDB', {});
});
afterEach(() => vi.unstubAllGlobals());

describe('a typed password', () => {
	it('is sent once, pressed twice', async () => {
		await seed({ a: { ...complete, esse3Refusal: ENDED } });
		const { session, accountStore } = await tab();
		expect(session.needs).toEqual({ a: ['esse3'] });
		const results = await Promise.all([
			session.reauthenticate('a', 'new'),
			session.reauthenticate('a', 'new')
		]);
		expect(results.map(({ ok }) => ok)).toEqual([true, true]);
		expect(esse3.sent).toEqual(['new']);
		expect(session.needs).toEqual({});
		const kept = await accountStore.secrets('a');
		expect(kept).toMatchObject({ password: 'new', wsToken: 'key', privateToken: 'private' });
		expect(kept?.esse3Refusal).toBeUndefined();
	});

	it('is sent once from two tabs, right or wrong', async () => {
		for (const [password, ok] of [
			['wrong', false],
			['new', true]
		] as const) {
			resetMemoryStorage();
			esse3.sent = [];
			await seed({ a: { ...complete, esse3Refusal: ENDED } });
			const [one, two] = [await tab(), await tab()];
			const results = await Promise.all([
				one.session.reauthenticate('a', password),
				two.session.reauthenticate('a', password)
			]);
			expect(results.map((result) => result.ok)).toEqual([ok, ok]);
			expect(esse3.sent).toEqual([password]);
			expect(two.session.needs).toEqual(ok ? {} : { a: ['esse3'] });
		}
	});

	it('goes out again once it is typed again', async () => {
		await seed({ a: { ...complete, esse3Refusal: ENDED } });
		const { session, accountStore } = await tab();
		expect(await session.reauthenticate('a', 'wrong')).toEqual({
			ok: false,
			reason: 'bad_credentials'
		});
		expect((await accountStore.secrets('a'))?.password).toBe('old');
		expect(forgetRefusals).not.toHaveBeenCalled();
		await new Promise((done) => setTimeout(done, 5));
		expect((await session.reauthenticate('a', 'new')).ok).toBe(true);
		expect(esse3.sent).toEqual(['wrong', 'new']);
		expect(forgetRefusals).toHaveBeenCalledOnce();
	});
});

describe('a typed password accepted while the storage gives no answer', () => {
	it('is no sign-in: it fails, the sign-in is still asked for, and the next press that is answered does it', async () => {
		await seed({ a: { ...complete, esse3Refusal: ENDED } });
		const { session, accountStore } = await tab();
		const { StorageNotAnswering } = await import('#lib/data/idb.ts');
		storage.fail['put:vault'] = () => new StorageNotAnswering();
		await expect(session.reauthenticate('a', 'new')).rejects.toBeInstanceOf(StorageNotAnswering);
		expect(esse3.sent).toEqual(['new']);
		expect(session.needs).toEqual({ a: ['esse3'] });
		storage.fail = {};
		expect((await accountStore.secrets('a'))?.password).toBe('old');
		expect((await session.reauthenticate('a', 'new')).ok).toBe(true);
		expect(session.needs).toEqual({});
	});
});

describe('a typed password accepted as another tab signs the account out', () => {
	it.each([
		['its password', 1],
		['its record', 2]
	])('puts nothing of the account back, %s on its way', async (_, held) => {
		await seed({ a: complete, b: complete });
		// Not told in time what the other tab does.
		vi.stubGlobal('BroadcastChannel', undefined);
		const [one, other] = [await tab(), await tab()];
		let writes = 0;
		let go!: () => void;
		const gate = new Promise<void>((done) => (go = done));
		Object.defineProperty(storage.gate, 'put:vault', {
			get: () => (++writes === held ? gate : undefined)
		});
		const signedIn = one.session.reauthenticate('a', 'new');
		await vi.waitFor(() => expect(writes).toBe(held));
		await other.session.signOut('a');
		expect(keys('vault', 'acct/a/')).toEqual([]);
		go();
		expect((await signedIn).ok).toBe(false);
		expect(keys('vault', 'acct/a/')).toEqual([]);
		expect(keys('vault', 'acct/b/')).toHaveLength(2);
	});
});

describe('a sign-in that ended', () => {
	it('is told once for an account that is not the active one, however often it is found', async () => {
		await seed({ a: complete, b: complete });
		const { session } = await tab();
		await session.apiFor('a');
		await session.apiFor('b');
		for (let i = 0; i < 3; i++) {
			opened.get('b')![0]('esse3');
			opened.get('b')![0]('moodle');
			opened.get('a')![0]('moodle');
		}
		expect(session.events).toEqual([{ type: 'reauth_required', accountId: 'b' }]);
		expect(session.needs).toEqual({ b: ['esse3', 'moodle'], a: ['moodle'] });
	});

	it('is known at the next start, before anything is asked of a service', async () => {
		await seed({
			a: { ...complete, esse3Refusal: ENDED, keyRefusal: ENDED },
			b: { ...complete, esse3Refusal: { at: 1, tries: 1 }, keyRefusal: { at: 1, tries: 1 } }
		});
		const { session } = await tab();
		expect(session.needs).toEqual({ a: ['esse3', 'moodle'] });
		expect(session.events).toEqual([]);
	});

	it('is over in every tab once the student signed in again in one', async () => {
		await seed({ a: { ...complete, pagesRefusal: ENDED } });
		const [one, two] = [await tab(), await tab()];
		expect(two.session.needs).toEqual({ a: ['moodle'] });
		const result = await one.session.reauthenticateMoodle('a', {
			wsToken: 'key2',
			privateToken: 'private2'
		});
		expect(result.ok).toBe(true);
		expect(one.session.needs).toEqual({});
		await vi.waitFor(() => expect(two.session.needs).toEqual({}));
		expect((await one.accountStore.secrets('a'))?.pagesRefusal).toBeUndefined();
	});
});

describe('accounts saved without all their keys', () => {
	it.each([
		['the password', { ...complete, password: undefined }],
		['the private token', { ...complete, privateToken: null }],
		['the key', { ...complete, wsToken: undefined }]
	])('go without %s, with all that is theirs; the others stay', async (_name, own) => {
		await seed({ a: own, b: complete });
		for (const id of ['a', 'b']) {
			localStorage.setItem(`mybicocca:library-bookings:${id}`, '1');
			localStorage.setItem(`mybicocca:library-last:${id}`, 'x');
		}
		const { session } = await tab();
		expect(session.accounts.map(({ id }) => id)).toEqual(['b']);
		expect(session.activeId).toBe('b');
		await session.swept;
		expect(keys('vault')).toEqual(['acct/b/account', 'acct/b/secrets']);
		expect(keys('cache', 'acct/')).toEqual(['acct/b/-/grades']);
		expect(Object.keys(localStorage).filter((key) => key.endsWith(':a'))).toEqual([]);
		expect(Object.keys(localStorage).filter((key) => key.endsWith(':b'))).toHaveLength(2);
	});

	it('stay, though not shown, where their keys are there and only cannot be opened', async () => {
		await seed({ a: complete, b: complete });
		storage.stores.vault.set('acct/a/secrets', { broken: true });
		const { session } = await tab();
		await session.swept;
		expect(session.accounts.map(({ id }) => id)).toEqual(['b']);
		expect(keys('vault', 'acct/a/')).toEqual(['acct/a/account', 'acct/a/secrets']);
	});

	it('are left alone on storage that is in memory only', async () => {
		await seed({ a: { ...complete, password: undefined } });
		storage.volatile = true;
		const { session } = await tab();
		expect(session.swept).toBeUndefined();
		expect(keys('vault', 'acct/a/')).toHaveLength(2);
	});
});

describe('signing out', () => {
	it('takes the two small things the library page keeps', async () => {
		await seed({ a: complete, b: complete });
		localStorage.setItem('mybicocca:library-bookings:a', '1');
		localStorage.setItem('mybicocca:library-last:a', 'x');
		localStorage.setItem('mybicocca:library-last:b', 'x');
		const { session } = await tab();
		await session.signOut('a');
		expect(Object.keys(localStorage)).toEqual(['mybicocca:library-last:b']);
	});
});
