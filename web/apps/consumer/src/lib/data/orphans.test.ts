/*
 * The start's sweep of what gone accounts left (orphans.ts). A mistake here deletes a signed-in student's data: each case that must keep
 * something is tested as carefully as each that must remove it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryLocks, memoryStorage, resetMemoryStorage } from '#lib/testing/memoryStorage.ts';

vi.mock('#lib/data/idb.ts', async (original) => ({
	...(await original<typeof import('#lib/data/idb.ts')>()),
	...(await import('#lib/testing/memoryStorage.ts')).memoryIdb()
}));

const storage = memoryStorage();
let locks: ReturnType<typeof memoryLocks>;

const modules = async () => ({
	...(await import('./orphans.ts')),
	...(await import('./vault.ts')),
	...(await import('./idb.ts'))
});

/** A signed-in account `a` (record, secrets, a cached page) and what a gone account `z` left. */
async function seed() {
	const { vault } = await modules();
	await vault.set('acct/a/account', { id: 'a' });
	await vault.set('acct/a/secrets', { password: 'a' });
	storage.stores.cache.set('acct/a/-/grades', { updatedAt: 1, plain: '[]' });
	await vault.set('acct/z/secrets', { password: 'z' });
	storage.stores.cache.set('acct/z/-/grades', { updatedAt: 1, plain: '[]' });
}

const keys = (store: 'vault' | 'cache' | 'keys') => [...storage.stores[store].keys()].sort();

beforeEach(() => {
	vi.resetModules();
	resetMemoryStorage();
	locks = memoryLocks();
	Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
});
afterEach(() => {
	Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
});

describe('the sweep at every start', () => {
	it('removes what lies under an account with no account record, in the vault and the cache', async () => {
		await seed();
		const { sweepOrphans } = await modules();
		expect(await sweepOrphans()).toEqual(['z']);
		expect(keys('vault')).toEqual(['acct/a/account', 'acct/a/secrets']);
		expect(keys('cache')).toEqual(['acct/a/-/grades']);
	});

	it('keeps the account an onboarding stages in another tab', async () => {
		await seed();
		const { sweepOrphans, holdOnboarding } = await modules();
		const release = holdOnboarding('z');
		await vi.waitFor(() => expect(locks.held.has('mybicocca:onboarding:z')).toBe(true));
		expect(await sweepOrphans()).toEqual([]);
		expect(keys('cache')).toContain('acct/z/-/grades');
		release();
	});

	it('keeps the account an onboarding gone to sign in to E-Learning in this tab comes back to', async () => {
		await seed();
		const { sweepOrphans, vault } = await modules();
		await vault.set('handoff/state-1/progress', { accountId: 'z' });
		expect(await sweepOrphans()).toEqual([]);
		expect(keys('vault')).toContain('acct/z/secrets');
	});

	it('keeps the account of an onboarding coming back from its sign-in as the sweep runs', async () => {
		await seed();
		const { sweepOrphans, holdOnboarding, vault } = await modules();
		await vault.set('handoff/state-1/progress', { accountId: 'z' });
		let open!: () => void;
		storage.gate['entries:vault'] = new Promise<void>((done) => (open = done));
		const query = vi.spyOn(locks, 'query');
		const sweeping = sweepOrphans();
		await vi.waitFor(() => expect(query).toHaveBeenCalledOnce());
		// The page marks the account and takes the progress, after the locks were asked for.
		const release = holdOnboarding('z');
		await vault.delete('handoff/state-1/progress');
		open();
		expect(await sweeping).toEqual([]);
		expect(keys('vault')).toContain('acct/z/secrets');
		expect(keys('cache')).toContain('acct/z/-/grades');
		release();
	});

	it('keeps an account whose record the vault key no longer opens: a record is a record', async () => {
		await seed();
		const { sweepOrphans } = await modules();
		storage.stores.vault.set('acct/y/account', {
			iv: new Uint8Array(12),
			data: new ArrayBuffer(32)
		});
		storage.stores.cache.set('acct/y/-/grades', { updatedAt: 1, plain: '[]' });
		expect(await sweepOrphans()).toEqual(['z']);
		expect(keys('cache')).toContain('acct/y/-/grades');
	});

	it.each([
		['gives no answer', async () => new (await import('./idb.ts')).StorageNotAnswering()],
		['fails to be read', async () => new Error('Internal error opening database')]
	])(
		'removes nothing when the vault %s: "no accounts found" is not "no accounts"',
		async (_how, failure) => {
			await seed();
			const error = await failure();
			storage.fail['entries:vault'] = () => error;
			const { sweepOrphans } = await modules();
			await expect(sweepOrphans()).rejects.toBe(error);
			storage.fail = {};
			expect(keys('vault')).toContain('acct/z/secrets');
			expect(keys('cache')).toContain('acct/z/-/grades');
		}
	);

	it('removes nothing from storage kept in memory only', async () => {
		await seed();
		storage.volatile = true;
		const { sweepOrphans } = await modules();
		expect(await sweepOrphans()).toEqual([]);
		expect(keys('cache')).toContain('acct/z/-/grades');
	});

	it('removes nothing where the other tabs cannot be asked (no Web Locks)', async () => {
		await seed();
		Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
		const { sweepOrphans } = await modules();
		expect(await sweepOrphans()).toEqual([]);
		expect(keys('vault')).toContain('acct/z/secrets');
	});

	it('waits for a sign-in committing in another tab, whose secrets come before its record', async () => {
		await seed();
		const { sweepOrphans, vault } = await modules();
		let commit!: () => void;
		const committing = locks.request('mybicocca:accounts', async () => {
			await vault.set('acct/n/secrets', { password: 'n' });
			await new Promise<void>((done) => (commit = done));
			await vault.set('acct/n/account', { id: 'n' });
		});
		await vi.waitFor(() => expect(commit).toBeTypeOf('function'));
		const sweeping = sweepOrphans();
		commit();
		await committing;
		expect(await sweeping).toEqual(['z']);
		expect(keys('vault')).toEqual(
			['acct/a/account', 'acct/a/secrets', 'acct/n/account', 'acct/n/secrets'].sort()
		);
	});
});
