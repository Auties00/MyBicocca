import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isCodeLoadError } from './preloadRecovery.ts';
import { memoryStorage, resetMemoryStorage } from '#lib/testing/memoryStorage.ts';

vi.mock('#lib/data/idb.ts', async (original) => ({
	...(await original<typeof import('#lib/data/idb.ts')>()),
	...(await import('#lib/testing/memoryStorage.ts')).memoryIdb()
}));
const storage = memoryStorage();
/* The accounts are read in one go; opening one reads its secrets, which fails as code that did not arrive does. */
const opening = (error: Error) => (storage.fail['get:vault'] = () => error);

/** The app's start: its session, and what the signed-in pages and the sign-in pages do on it. */
async function start() {
	vi.resetModules();
	const { session } = await import('./session.svelte.ts');
	const app = await import('../../routes/(app)/+layout.ts');
	const login = await import('../../routes/login/+layout.ts');
	return { session, app: app.load, login: login.load };
}

async function signedIn() {
	vi.resetModules();
	const { vault } = await import('./vault.ts');
	await vault.set('acct/a/account', { id: 'a', username: 'a', careers: [], lastUsedAt: 1 });
	await vault.set('acct/a/secrets', { password: 'x', wsToken: 'w', privateToken: 'p' });
	storage.stores.meta.set('activeAccountId', 'a');
}

describe('a start that cannot open the account kept', () => {
	beforeEach(() => {
		resetMemoryStorage();
		vi.stubGlobal('window', new EventTarget());
	});

	it('shows the pages of the account when it opens, and the sign-in only where none is kept', async () => {
		const none = await start();
		await expect(none.app()).rejects.toMatchObject({ status: 307 });
		await expect(none.login()).resolves.toBeUndefined();
		await signedIn();
		await expect((await start()).app()).resolves.toBeUndefined();
	}, 120_000);

	it('says its code did not arrive, at the address asked for, and never sends to the sign-in', async () => {
		await signedIn();
		const cut = new TypeError('Failed to fetch dynamically imported module: /_app/session.js');
		opening(cut);
		const { session, app, login } = await start();
		for (const load of [app, login]) {
			const thrown = await load().then(
				() => undefined,
				(error: unknown) => error
			);
			expect(thrown).toBe(cut);
			expect(isCodeLoadError(thrown)).toBe(true);
		}
		expect(session.accounts.map(({ id }) => id)).toEqual(['a']);
		// Loaded again, the code there: as before.
		storage.fail = {};
		const again = await start();
		await expect(again.app()).resolves.toBeUndefined();
		expect(again.session.current?.account.id).toBe('a');
	}, 120_000);

	it('is not over once the accounts are read, while the one in use still does not open', async () => {
		await signedIn();
		storage.fail['entries:vault'] = () => new Error('a fault');
		const { session, app } = await start();
		await expect(app()).rejects.toMatchObject({ status: 503 });
		storage.fail = {};
		opening(new Error('a fault'));
		expect(await session.retryLoad()).toBe(false);
		expect(session.accountsUnread).toBe(false);
	}, 120_000);

	it('sends to the sign-in once that account has signed out in another tab', async () => {
		await signedIn();
		const fault = new Error('a fault');
		opening(fault);
		const { session, app, login } = await start();
		await expect(app()).rejects.toBe(fault);
		session.accounts = [];
		await expect(app()).rejects.toMatchObject({ status: 307 });
		await expect(login()).resolves.toBeUndefined();
	}, 120_000);
});
