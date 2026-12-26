import type { Esse3Jwt } from '#lib/api/auth/esse3Token.ts';
import type { Cookie } from '#lib/api/cookies.ts';
import type { Account } from './account.ts';
import { idbGet, idbPut, visit } from './idb.ts';
import { HOLD_WAIT_MS, holdAccount, releaseAccount } from './accountWrites.ts';
import { vault } from './vault.ts';

/** What an account needs to call the services, kept encrypted in the vault. */
export interface Secrets {
	/** Only with "remember on this device": Esse3 tokens lapse after five minutes unused. */
	password?: string;
	esse3Jwt?: Esse3Jwt;
	wsToken?: string;
	privateToken?: string | null;
	/** Compass canteen token, separate from the university sign-in and encrypted with the account. */
	compassToken?: string;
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

const prefix = (accountId: string) => `acct/${accountId}/`;
const ACCOUNT = 'account';
const updates = new Map<string, Promise<unknown>>();

/** Accounts, their secrets and cookie jars, all under `acct/{id}/` so one prefix wipes an account. */
export const accountStore = {
	async accounts(): Promise<Account[]> {
		const entries = await vault.entries<Account>('acct/');
		return entries.filter(([key]) => key.endsWith(`/${ACCOUNT}`)).map(([, account]) => account);
	},

	saveAccount(account: Account): Promise<void> {
		return vault.set(`${prefix(account.id)}${ACCOUNT}`, account);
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
		return this.signInSecrets(accountId, (current) => current && update(current));
	},

	/** As `updateSecrets`, also for an account signing in for the first time, with nothing kept yet. */
	signInSecrets(
		accountId: string,
		update: (secrets: Secrets | undefined) => Secrets | undefined
	): Promise<void> {
		const run = (updates.get(accountId) ?? Promise.resolve()).then(async () => {
			const since = visit();
			const next = update(await this.secrets(accountId));
			if (next !== undefined) await vault.set(`${prefix(accountId)}secrets`, next, since);
		});
		updates.set(
			accountId,
			run.catch(() => undefined)
		);
		return run;
	},

	async jar(accountId: string, name: JarName): Promise<Cookie[]> {
		return (await vault.get<Cookie[]>(`${prefix(accountId)}jar/${name}`)) ?? [];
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
