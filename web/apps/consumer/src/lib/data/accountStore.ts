import type { Esse3Jwt } from '#lib/api/auth/esse3Token.ts';
import type { Refusal } from '#lib/api/auth/refusal.ts';
import type { Cookie } from '#lib/api/cookies.ts';
import type { Account } from './account.ts';
import { idbGet, idbKeys, idbPut, visit } from './idb.ts';
import { HOLD_WAIT_MS, holdAccount, releaseAccount } from './accountWrites.ts';
import { forgetSent } from './sendOnce.ts';
import { silent } from './silent.ts';
import { vault } from './vault.ts';

/** What an account needs to call the services, kept encrypted in the vault. */
export interface Secrets {
	/** Esse3 tokens lapse after five minutes unused: the password mints the next one. */
	password: string;
	esse3Jwt?: Esse3Jwt;
	/** What became of the password, once Esse3 refused it. */
	esse3Refusal?: Refusal;
	/** When Esse3 last refused a password the student typed for this account, in epoch milliseconds. */
	esse3TypedAt?: number;
	/** E-Learning's key, and the private token that opens its pages: two of one sign-in. */
	wsToken: string;
	privateToken: string;
	/** What became of each, once E-Learning refused it. */
	keyRefusal?: Refusal;
	pagesRefusal?: Refusal;
	/** When Moodle was last asked for a web session: it counts for the user, whatever they signed in with. */
	autologinAt?: number;
	/** What E-Learning last said of its key when asked, and when, in epoch milliseconds. */
	keyChecked?: { works: boolean; at: number };
	/** Compass canteen token, separate from the university sign-in and encrypted with the account. */
	compassToken?: string;
	/** What became of it, once the canteen refused it, and when it last worked, in epoch milliseconds. */
	compassRefusal?: Refusal;
	compassChecked?: { works: boolean; at: number };
	/** CoffeecApp OAuth tokens and user id, separate from the university sign-in. */
	coffeecApp?: {
		uid: string;
		accessToken: string;
		refreshToken: string | null;
		/** CoffeecApp refused to renew it: nothing is asked with it again, until the next sign-in. */
		ended?: true;
	};
	/** Food preferences and saved dishes for the Mensa menu, kept in the encrypted account vault. */
	mensaAllergenIds?: number[];
	mensaHideAllergenDishes?: boolean;
	mensaFavoriteDishIds?: number[];
	mensaFavoriteDishes?: Array<{ id: number; name: string }>;
	mensaPickupPoints?: Record<number, string>;
}

/** The cookie jars an account keeps across reloads; Esse3's REST jar stays in memory. */
export type JarName = 'moodleWeb';

/** The two services of an account only its student can sign in to again. */
export type SignInNeed = 'esse3' | 'moodle';

export interface StoredAccounts {
	accounts: Account[];
	/** The sign-ins that ended, by account, Esse3's first; none for one whose sign-ins work. */
	needs: Record<string, readonly SignInNeed[]>;
	incomplete: string[];
	/** Those kept whose own records can't be read, where the list can't be either. */
	unread: string[];
}

function signInNeeds({ esse3Refusal, keyRefusal, pagesRefusal }: Partial<Secrets>): SignInNeed[] {
	const needs: SignInNeed[] = [];
	if (esse3Refusal?.ended) needs.push('esse3');
	if (keyRefusal?.ended || pagesRefusal?.ended) needs.push('moodle');
	return needs;
}

const prefix = (accountId: string) => `acct/${accountId}/`;
const ACCOUNT = 'account';
const updates = new Map<string, Promise<unknown>>();

/**
 * The accounts' records and secrets read one at a time, where the list can't be read: a damaged record
 * then costs its own account only. Fails as the list did where not even the keys can be read.
 */
async function readSingly(): Promise<{ entries: Array<[string, unknown]>; unread: string[] }> {
	const entries: Array<[string, unknown]> = [];
	const unread = new Set<string>();
	for (const key of await idbKeys('vault', 'acct/')) {
		const [, id, name] = key.split('/');
		if (name !== ACCOUNT && name !== 'secrets') continue;
		try {
			entries.push([key, await vault.get(key)]);
		} catch (error) {
			if (silent(error)) throw error;
			unread.add(id);
		}
	}
	return {
		entries: entries.filter(([key]) => !unread.has(key.split('/')[1])),
		unread: [...unread]
	};
}

/** Runs `write` for the account's secrets after what was begun before it. */
function inTurn(accountId: string, write: () => Promise<unknown>): Promise<void> {
	const run = (updates.get(accountId) ?? Promise.resolve()).then(async () => void (await write()));
	updates.set(
		accountId,
		run.catch(() => undefined)
	);
	return run;
}

/** Accounts, their secrets and cookie jars, all under `acct/{id}/` so one prefix wipes an account. */
export const accountStore = {
	/**
	 * The accounts stored, with what each needs its student for. One without its password or either of its
	 * E-Learning tokens (of a version that let it) is no account: it is left out, and named `incomplete`.
	 */
	async accounts(): Promise<StoredAccounts> {
		const { entries, unread } = await vault.entries<unknown>('acct/').then(
			(list) => ({ entries: list, unread: [] as string[] }),
			(error: unknown) => {
				if (silent(error)) throw error;
				return readSingly();
			}
		);
		const records = new Map(entries);
		// Secrets that are there but no longer open: such an account is left out, not taken for incomplete.
		const kept = new Set(await idbKeys('vault', 'acct/'));
		const found: StoredAccounts = { accounts: [], needs: {}, incomplete: [], unread };
		for (const [key, record] of entries) {
			if (!key.endsWith(`/${ACCOUNT}`)) continue;
			const account = record as Account;
			const secretsKey = `${prefix(account.id)}secrets`;
			const secrets = records.get(secretsKey) as Partial<Secrets> | undefined;
			if (secrets?.password && secrets.wsToken && secrets.privateToken) {
				found.accounts.push(account);
				const needs = signInNeeds(secrets);
				if (needs.length > 0) found.needs[account.id] = needs;
			} else if (secrets !== undefined || !kept.has(secretsKey)) {
				found.incomplete.push(account.id);
			}
		}
		return found;
	},

	/** Removes the records of incomplete accounts; the sweep takes what else is kept of them (orphans.ts). */
	async forgetIncomplete(): Promise<void> {
		for (const id of (await this.accounts()).incomplete) {
			await vault.delete(`${prefix(id)}${ACCOUNT}`);
		}
	},

	saveAccount(account: Account): Promise<void> {
		return vault.set(`${prefix(account.id)}${ACCOUNT}`, account);
	},

	/** As `saveAccount`, for an account that is here: whether it still is. Signed out meanwhile, in another tab too, it stays gone. */
	changeAccount(account: Account): Promise<boolean> {
		return vault.replace(`${prefix(account.id)}${ACCOUNT}`, account);
	},

	/** What is kept for the account; undefined for one that isn't here (any more). */
	secrets(accountId: string): Promise<Secrets | undefined> {
		return vault.get<Secrets>(`${prefix(accountId)}secrets`);
	},

	/**
	 * Applies `update` to what is kept for the account, after its earlier updates, so concurrent
	 * renewals don't lose writes. Nothing is written for an account that isn't here (any more).
	 */
	updateSecrets(accountId: string, update: (secrets: Secrets) => Secrets): Promise<void> {
		return inTurn(accountId, async () => {
			const since = visit();
			const current = await this.secrets(accountId);
			if (current === undefined) return;
			// Gone by now, in another tab: it stays gone.
			await vault.replace(`${prefix(accountId)}secrets`, update(current), since);
		});
	},

	/** As `updateSecrets`, also for an account signing in for the first time, with nothing kept yet. */
	signInSecrets(
		accountId: string,
		update: (secrets: Secrets | undefined) => Secrets
	): Promise<void> {
		return inTurn(accountId, async () => {
			const since = visit();
			const next = update(await this.secrets(accountId));
			await vault.set(`${prefix(accountId)}secrets`, next, since);
		});
	},

	/** None where its record can't be read: the pages are signed in to again, and it is written anew. */
	async jar(accountId: string, name: JarName): Promise<Cookie[]> {
		const kept = await vault
			.get<Cookie[]>(`${prefix(accountId)}jar/${name}`)
			.catch((error: unknown) => {
				if (silent(error)) throw error;
				return undefined;
			});
		return kept ?? [];
	},

	/** Empties a jar; one that isn't there stays so. */
	async emptyJar(accountId: string, name: JarName): Promise<void> {
		await vault.replace(`${prefix(accountId)}jar/${name}`, []);
	},

	saveJar(accountId: string, name: JarName, cookies: readonly Cookie[]): Promise<void> {
		return vault.set(`${prefix(accountId)}jar/${name}`, cookies);
	},

	/**
	 * Stops every write of the account's (it is signing out) and waits for those under way, its
	 * secrets' updates among them, 5 s at most: none lands after the wipe (accountWrites.ts).
	 */
	async retire(accountId: string): Promise<void> {
		await holdAccount(accountId);
		let timer: ReturnType<typeof setTimeout> | undefined;
		await Promise.race([
			updates.get(accountId),
			new Promise<void>((done) => (timer = setTimeout(done, HOLD_WAIT_MS)))
		]);
		clearTimeout(timer);
	},

	/** Lets the account's writes through again: a sign-out that failed, a new sign-in. */
	restore(accountId: string): void {
		releaseAccount(accountId);
	},

	/** Forgets everything the vault holds for the account. */
	wipe(accountId: string): Promise<void> {
		forgetSent(accountId);
		return vault.deletePrefix(prefix(accountId));
	}
};

/** Plain values about the signed-in state, readable before the vault key is. */
export interface Meta {
	activeAccountId: string | null;
}

export async function readMeta(): Promise<Meta> {
	const activeAccountId = await idbGet<string | null>('meta', 'activeAccountId');
	return { activeAccountId: activeAccountId ?? null };
}

export async function writeMeta(meta: Meta): Promise<void> {
	await idbPut('meta', 'activeAccountId', meta.activeAccountId);
}
