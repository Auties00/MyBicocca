/**
 * Every write of an account's data on disk, in the vault (vault.ts) and the cache (queryStore.ts),
 * goes through here: while the account signs out none is made, and the sign-out waits for those
 * under way (a page still being sealed, a token being renewed), so none lands after the wipe and
 * puts back what it removed.
 */

/** How long a sign-out waits for a write under way that never ends. */
export const HOLD_WAIT_MS = 5000;

/** The accounts signing out or signed out, by id. */
const held = new Set<string>();
/** How to read the accounts again, while it is not known which are still here (`checkAccounts`). */
let unsure: { read: () => Promise<void>; reading?: Promise<void> } | undefined;

/**
 * Reads the accounts with `read`, and lets no write of an account's through until that is done: another page
 * may have signed one out (`read` holds those gone). A read that fails is made again by the next write.
 */
export function checkAccounts(read: () => Promise<void>): Promise<void> {
	unsure = { read };
	return accountsChecked();
}

/** Once it is known which accounts are here; at once, but for the time `checkAccounts` reads them. */
export async function accountsChecked(): Promise<void> {
	while (unsure) {
		const mine = unsure;
		mine.reading ??= mine.read().finally(() => (mine.reading = undefined));
		await mine.reading;
		if (unsure === mine) unsure = undefined;
	}
}

/** The writes of each account under way. */
const underway = new Map<string, Set<Promise<unknown>>>();

/** The account a key of the vault or the cache belongs to (`acct/<id>/…`), if any. */
export function accountOfKey(key: string): string | undefined {
	const match = /^acct\/([^/]+)\//.exec(key);
	return match ? decodeURIComponent(match[1]) : undefined;
}

/** Runs a write of `key`, or none while its account is held (resolving to `dropped`). */
export function guarded<T>(key: string, run: () => Promise<T>, dropped: T): Promise<T> {
	const account = accountOfKey(key);
	if (account === undefined) return run();
	if (unsure) return accountsChecked().then(() => guarded(key, run, dropped));
	if (held.has(account)) return Promise.resolve(dropped);
	const running = run();
	const writes = underway.get(account) ?? new Set();
	underway.set(account, writes.add(running));
	const done = () => writes.delete(running);
	running.then(done, done);
	return running;
}

/**
 * Stops the account's writes and waits for those under way, `HOLD_WAIT_MS` at most for one that
 * never ends. The account stays held until `releaseAccount` (a sign-out that failed, a new sign-in).
 */
export async function holdAccount(accountId: string, waitMs = HOLD_WAIT_MS): Promise<void> {
	held.add(accountId);
	const writes = [...(underway.get(accountId) ?? [])];
	if (!writes.length) return;
	let timer: ReturnType<typeof setTimeout> | undefined;
	await Promise.race([
		Promise.allSettled(writes),
		new Promise<void>((done) => (timer = setTimeout(done, waitMs)))
	]);
	clearTimeout(timer);
}

/** Lets the account's writes through again. */
export function releaseAccount(accountId: string): void {
	held.delete(accountId);
}

/**
 * Waits for `running`, `ms` at most: whether it ended (and with what) or is still under way. What
 * never ends (storage that stops answering mid-way) keeps no sign-out waiting for ever.
 */
export async function atMost<T>(
	running: Promise<T>,
	ms = HOLD_WAIT_MS
): Promise<{ ended: true; value: T } | { ended: false }> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			running.then((value) => ({ ended: true as const, value })),
			new Promise<{ ended: false }>(
				(done) => (timer = setTimeout(() => done({ ended: false }), ms))
			)
		]);
	} finally {
		clearTimeout(timer);
	}
}
