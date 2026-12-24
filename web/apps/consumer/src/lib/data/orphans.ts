/**
 * What an account leaves on this device once it is gone: the sweep at every start removes what lies
 * under `acct/<id>/` in the vault and the cache with no account record for `<id>` (a sign-out whose
 * cached pages would not delete, a tab closed half-way). It never touches an onboarding under way,
 * in this tab or another (it holds the lock `onboarding:<id>`, or its progress waits for a same-tab
 * sign-in under `handoff/`), never runs where what this tab reads is not what the browser keeps
 * (storage that gives no answer or fails to be read, storage in memory only), and runs under the lock
 * sign-in commits under, so an account another tab is adding at that moment is never swept. A tab
 * still on the previous version takes neither lock: its sign-in at the moment another tab starts can
 * lose its secrets, written before its record (rare, only around an update; it costs one sign-in).
 */
import { idbDeletePrefix, idbEntries, idbVolatile } from './idb.ts';
import { withLock } from './locks.ts';
import { vault } from './vault.ts';

/** The lock sign-in commits an account under (session.svelte.ts), and the sweep runs under. */
export const ACCOUNTS_LOCK = 'accounts';
const ONBOARDING = 'mybicocca:onboarding:';

type Locks = Pick<LockManager, 'request' | 'query'>;
const locks = (): Locks | undefined =>
	typeof navigator === 'undefined' ? undefined : (navigator.locks as Locks | undefined);

/**
 * Marks the onboarding staging `accountId` as under way, for every tab's sweep, until the function
 * given back is called (committed, given up, or staged under another id).
 */
export function holdOnboarding(accountId: string): () => void {
	const manager = locks();
	if (!manager) return () => undefined;
	let release!: () => void;
	const held = new Promise<void>((done) => (release = done));
	void manager.request(ONBOARDING + accountId, () => held).catch(() => undefined);
	return release;
}

/** The accounts onboardings stage in this browser's tabs; undefined where no tab can be asked. */
async function onboardings(): Promise<Set<string> | undefined> {
	const manager = locks();
	if (!manager?.query) return undefined;
	const { held = [], pending = [] } = await manager.query();
	const ids = new Set<string>();
	for (const lock of [...held, ...pending])
		if (lock.name?.startsWith(ONBOARDING)) ids.add(lock.name.slice(ONBOARDING.length));
	return ids;
}

/** The account segment of a key under `acct/`. */
const segment = (key: string) => /^acct\/([^/]+)\//.exec(key)?.[1];

/**
 * Removes what no account owns, and says whose it was. Nothing where the onboardings cannot be asked
 * or the accounts cannot be read: no answer or a failure (thrown, so nothing is swept), or storage in
 * memory only.
 */
export function sweepOrphans(): Promise<string[]> {
	return withLock(ACCOUNTS_LOCK, async () => {
		const staged = await onboardings();
		if (staged === undefined || (await idbVolatile())) return [];
		// The account records as stored, opened or not: one the key no longer opens is still one.
		const vaultKeys = (await idbEntries('vault', 'acct/')).map(([key]) => key);
		const owned = new Set(staged);
		for (const key of vaultKeys) {
			const id = segment(key);
			if (id !== undefined && key === `acct/${id}/account`) owned.add(id);
		}
		// An onboarding gone to sign in to E-Learning in this tab comes back to its staged account.
		for (const [, kept] of await vault.entries<{ accountId?: unknown }>('handoff/'))
			if (typeof kept?.accountId === 'string') owned.add(kept.accountId);
		const cacheKeys = (await idbEntries('cache', 'acct/')).map(([key]) => key);
		// Asked again: one begun meanwhile has cached pages already, and one back from its sign-in may
		// have ended its progress. Each marks its account first (`holdOnboarding`).
		const since = await onboardings();
		if (since === undefined) return [];
		for (const id of since) owned.add(id);
		const orphans = new Set<string>();
		for (const key of [...vaultKeys, ...cacheKeys]) {
			const id = segment(key);
			if (id !== undefined && !owned.has(id)) orphans.add(id);
		}
		for (const id of orphans) {
			await idbDeletePrefix('vault', `acct/${id}/`);
			await idbDeletePrefix('cache', `acct/${id}/`);
		}
		return [...orphans];
	});
}
