import { flushSync } from 'svelte';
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

/*
 * A start whose read of the accounts kept fails (an error, not a storage that gives no answer): the
 * PIN of the app lock stays, and a student signing in then takes over every account kept.
 */
const storage = memoryStorage();
/* The reads that, failing, leave the accounts unknown: those kept, and the key that opens them. */
const STEPS = ['entries:vault', 'get:keys'] as const;
const bad = () => new DOMException('Internal error', 'UnknownError');

function memory() {
	const kept = new Map<string, string>();
	return {
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => void kept.set(key, value),
		removeItem: (key: string) => void kept.delete(key)
	};
}

/* The pages opened so far: closed at each start, so that only the new one hears and is heard. */
const stops: Array<() => void> = [];
const Channel = globalThis.BroadcastChannel;
const channels = new Set<BroadcastChannel>();
class Heard extends Channel {
	constructor(name: string) {
		super(name);
		channels.add(this);
	}
	override postMessage(message: unknown) {
		if (channels.has(this)) super.postMessage(message);
	}
}
function closeAll() {
	for (const stop of stops.splice(0)) stop();
	for (const channel of channels) channel.close();
	channels.clear();
	vi.stubGlobal('window', new EventTarget());
}

const settle = async () => {
	await new Promise((done) => setTimeout(done, 30));
	flushSync();
};

/** A page of the app with its own modules, over the browser's storage. */
async function open() {
	closeAll();
	vi.stubGlobal('sessionStorage', memory());
	vi.resetModules();
	const { session } = await import('#lib/data/session.svelte.ts');
	const { AppLock } = await import('#lib/features/settings/lock/appLock.svelte.ts');
	const lock = new AppLock();
	const stop = lock.watch();
	stops.push(stop);
	await session.load();
	await settle();
	return { session, lock, stop };
}

async function seed(...ids: string[]) {
	vi.resetModules();
	const { vault } = await import('#lib/data/vault.ts');
	for (const id of ids) {
		await vault.set(`acct/${id}/account`, {
			id,
			username: id,
			displayName: id,
			recordUserId: id,
			careers: [],
			lastUsedAt: 1
		});
		await vault.set(`acct/${id}/secrets`, { password: 'x', wsToken: 'w', privateToken: 'p' });
	}
	storage.stores.meta.set('activeAccountId', ids[0]);
}

/** Student a, signed in with a PIN, and the app closed. */
async function withPin() {
	await seed('a');
	const first = await open();
	await first.lock.enable('2580', 5);
	first.stop();
}

function signIn(session: Awaited<ReturnType<typeof open>>['session'], id: string) {
	return session.completeOnboarding({
		esse3: {
			username: id,
			password: 'x',
			user: { userId: id, firstName: id, lastName: 'R', personId: 1, fiscalCode: '' },
			careers: [],
			esse3Jwt: { jwt: 'j', expiresAt: 0 }
		},
		elearning: { wsToken: 'w', privateToken: 'p', learning: null }
	} as never);
}

beforeEach(() => {
	resetMemoryStorage();
	Object.defineProperty(navigator, 'locks', { value: memoryLocks(), configurable: true });
	vi.stubGlobal('indexedDB', {});
	vi.stubGlobal('BroadcastChannel', Heard);
	vi.stubGlobal('localStorage', memory());
	vi.stubGlobal('window', new EventTarget());
	vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
});

describe('the PIN when the accounts kept could not be read', () => {
	it.each(STEPS)(
		'stays after a start whose %s failed, and asks at the next',
		async (step) => {
			await withPin();
			storage.fail[step] = bad;
			const failed = await open();
			failed.stop();
			expect(failed.session.accounts).toEqual([]);
			expect(failed.lock.enabled).toBe(true);
			storage.fail = {};
			const next = await open();
			next.stop();
			expect(next.session.accounts.map((account) => account.id)).toEqual(['a']);
			expect(next.lock.enabled).toBe(true);
			expect(next.lock.locked).toBe(true);
		},
		60_000
	);

	it('an account in use whose mark cannot be read signs nobody out: the lock asks', async () => {
		await withPin();
		storage.fail['get:meta'] = bad;
		const failed = await open();
		expect(failed.session.accounts.map((account) => account.id)).toEqual(['a']);
		expect(failed.lock.enabled).toBe(true);
		expect(failed.lock.locked).toBe(true);
	}, 60_000);

	it('a PIN forgotten where every read fails signs out the unseen accounts too, and goes', async () => {
		await withPin();
		storage.fail['entries:vault'] = bad;
		const failed = await open();
		expect(failed.lock.locked).toBe(true);
		// "Hai dimenticato il PIN?": every account signs out (LockScreen.svelte), here none is shown.
		for (const account of [...failed.session.accounts]) await failed.session.signOut(account.id);
		await failed.session.signOutUnseen();
		await settle();
		expect([...storage.stores.vault.keys()].filter((key) => key.startsWith('acct/'))).toEqual([]);
		expect(failed.lock.enabled).toBe(false);
	}, 60_000);

	it('a PIN forgotten spares a sign-in under way in another tab', async () => {
		await withPin();
		// Another tab stages its sign-in: secrets first, under its onboarding's lock (orphans.ts).
		const { holdOnboarding } = await import('#lib/data/orphans.ts');
		const release = holdOnboarding('x');
		storage.stores.vault.set('acct/x/secrets', { staged: true });
		storage.fail['get:keys'] = bad;
		const failed = await open();
		await failed.session.signOutUnseen();
		await settle();
		release();
		const left = [...storage.stores.vault.keys()].filter((key) => key.startsWith('acct/'));
		expect(left).toEqual(['acct/x/secrets']);
		expect(failed.lock.enabled).toBe(false);
	}, 60_000);

	it('goes once a later read that works finds nobody left', async () => {
		await withPin();
		storage.fail['entries:vault'] = bad;
		const failed = await open();
		storage.fail = {};
		// Signed out in another tab meanwhile; this page hears of it and reads again.
		for (const key of [...storage.stores.vault.keys()]) storage.stores.vault.delete(key);
		window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
		await vi.waitFor(() => expect(failed.session.accountsUnread).toBe(false));
		await settle();
		failed.stop();
		expect(failed.lock.enabled).toBe(false);
	}, 60_000);

	it('the same student signing in then is the account kept, not a second one', async () => {
		await withPin();
		storage.fail['entries:vault'] = bad;
		const failed = await open();
		storage.fail = {};
		await signIn(failed.session, 'a');
		await settle();
		const next = await open();
		next.stop();
		expect(next.session.accounts.map((account) => account.id)).toEqual(['a']);
		expect(next.lock.enabled).toBe(true);
	}, 60_000);

	it('another student signing in then takes over every account kept: none stays unseen', async () => {
		await withPin();
		storage.fail['get:keys'] = bad;
		const failed = await open();
		storage.fail = {};
		await signIn(failed.session, 'b');
		await settle();
		const ids = failed.session.accounts.map((account) => account.id);
		expect(ids).toContain('a');
		expect(ids).toHaveLength(2);
		// b alone signs out: a is still there, and so is the PIN.
		const b = ids.find((id) => id !== 'a')!;
		await failed.session.signOut(b);
		await settle();
		failed.stop();
		expect(failed.session.accounts.map((account) => account.id)).toEqual(['a']);
		expect(failed.lock.enabled).toBe(true);
	}, 60_000);
});
