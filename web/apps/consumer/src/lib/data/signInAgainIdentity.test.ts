import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryLocks, memoryStorage, resetMemoryStorage } from '#lib/testing/memoryStorage.ts';

vi.mock('#lib/data/idb.ts', async (original) => ({
	...(await original<typeof import('#lib/data/idb.ts')>()),
	...(await import('#lib/testing/memoryStorage.ts')).memoryIdb()
}));
vi.mock('#lib/ui/toast.svelte.ts', () => ({ toast: { show: () => 1 } }));
vi.mock('#lib/data/accountSession.ts', () => ({
	AccountSession: {
		open: async () => ({ dispose() {}, close() {}, retire() {}, forgetRefusals() {} })
	}
}));

/* Who the sign-in turns out to be: E-Learning's user, and Esse3's. */
const signedIn = { moodle: 222, esse3: 'b.bianchi' };
const learning = (userId: number, username: string) => ({
	userId,
	username,
	lang: 'it',
	isSiteAdmin: false,
	maxUploadBytes: 0,
	quotaBytes: 0
});
vi.mock('#lib/data/signIn.ts', async (original) => ({
	...(await original<typeof import('#lib/data/signIn.ts')>()),
	verifyMoodleTokens: async (_transport: unknown, tokens: object) => ({
		ok: true,
		session: { ...tokens, learning: learning(signedIn.moodle, 'someone') }
	}),
	verifyEsse3SignIn: async (_transport: unknown, username: string, password: string) => ({
		ok: true,
		session: {
			username,
			password,
			user: {
				userId: signedIn.esse3,
				firstName: 'B',
				lastName: 'Bianchi',
				personId: 2,
				fiscalCode: ''
			},
			careers: [],
			esse3Jwt: { jwt: 'new', expiresAt: 0 }
		}
	})
}));

async function seed(stored: ReturnType<typeof learning> | null) {
	vi.resetModules();
	const { vault } = await import('#lib/data/vault.ts');
	await vault.set('acct/a/account', {
		id: 'a',
		username: 'a.rossi@campus.unimib.it',
		displayName: 'Anna Rossi',
		recordUserId: 'a.rossi',
		careers: [],
		lastUsedAt: 1,
		learning: stored
	});
	await vault.set('acct/a/secrets', {
		password: 'old',
		wsToken: 'token-of-A',
		privateToken: 'p',
		keyRefusal: { at: 1, tries: 2, ended: true }
	});
	memoryStorage().stores.meta.set('activeAccountId', 'a');
	const { session } = await import('#lib/data/session.svelte.ts');
	await session.load();
	return { session, vault };
}

beforeEach(() => {
	resetMemoryStorage();
	Object.defineProperty(navigator, 'locks', { value: memoryLocks(), configurable: true });
	vi.stubGlobal('indexedDB', {});
	signedIn.moodle = 222;
	signedIn.esse3 = 'b.bianchi';
});

describe('signing an account in again as someone else', () => {
	it("E-Learning: another student's sign-in keeps nothing and says so", async () => {
		const { session, vault } = await seed(learning(111, 'a.rossi'));
		const result = await session.reauthenticateMoodle('a', {
			wsToken: 'token-of-B',
			privateToken: 'p-B'
		} as never);
		expect(result).toEqual({ ok: false, reason: 'other_account' });
		expect(await vault.get('acct/a/secrets')).toMatchObject({ wsToken: 'token-of-A' });
		expect(session.accounts[0]?.learning?.userId).toBe(111);
	}, 60_000);

	it("E-Learning: the student's own sign-in is taken, and an older account that kept no user is not shut out", async () => {
		signedIn.moodle = 111;
		const own = await seed(learning(111, 'a.rossi'));
		expect(
			(
				await own.session.reauthenticateMoodle('a', {
					wsToken: 'new-A',
					privateToken: 'p'
				} as never)
			).ok
		).toBe(true);
		resetMemoryStorage();
		const older = await seed(null);
		expect(
			(
				await older.session.reauthenticateMoodle('a', {
					wsToken: 'new-A',
					privateToken: 'p'
				} as never)
			).ok
		).toBe(true);
		expect(await older.vault.get('acct/a/secrets')).toMatchObject({ wsToken: 'new-A' });
	}, 60_000);

	it('Esse3: a sign-in that turns out to be another student keeps nothing', async () => {
		const { session, vault } = await seed(learning(111, 'a.rossi'));
		const result = await session.reauthenticate('a', 'typed');
		expect(result).toEqual({ ok: false, reason: 'other_account' });
		expect(await vault.get('acct/a/secrets')).toMatchObject({ password: 'old' });
	}, 60_000);
});
