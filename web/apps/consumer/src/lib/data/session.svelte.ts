import { v4 as randomUUID } from 'uuid';
import { liveTransport, type Transport } from '#lib/api/transport.ts';
import type { MoodleTokens } from '#lib/api/auth/moodleAuth.ts';
import {
	displayNameOf,
	normalizeUsername,
	reconcileCareers,
	toCareers,
	type Account,
	type AccountEvent,
	type Career,
	type LearningIdentity
} from './account.ts';
import type { AccountApi, AccountSession } from './accountSession.ts';
import {
	accountStore,
	readMeta,
	writeMeta,
	type SignInNeed,
	type StoredAccounts
} from './accountStore.ts';
import {
	idbDeletePrefix,
	idbKeys,
	idbVolatile,
	limitStart,
	storageAnswered,
	StorageNotAnswering,
	visit
} from './idb.ts';
import { AnotherTabSilent, isPing, pong, silentTab } from './silentTabs.ts';
import { forgetSignInAnyway } from './signInAnyway.ts';
import { holdRecords, silent } from './storedRecord.ts';
import { forgetAllLocalTraces, forgetLocalTraces } from './localTraces.ts';
import { RENEWAL_WAIT, withLock } from './locks.ts';
import { ACCOUNTS_LOCK, onboardings, sweepOrphans } from './orphans.ts';
import { accountsChecked, atMost, checkAccounts, holdAccount } from './accountWrites.ts';
import { toast } from '#lib/ui/toast.svelte.ts';
import { m } from '#lib/paraglide/messages.js';
import { accountPrefix } from './keys.ts';
import { cache } from './query.svelte.ts';
import { keyString } from './queryCache.ts';
import type { SignInFailure, VerifiedElearningSession, VerifiedEsse3Session } from './signIn.ts';

export type { AccountApi } from './accountSession.ts';
export type { VerifiedElearningSession, VerifiedEsse3Session } from './signIn.ts';

/** The signed-in context a page works in: the active account and its clients. */
export interface SessionScope {
	account: Account;
	api: AccountApi;
}

/** A scope narrowed to one of the account's careers, for the data Esse3 keeps per career. */
export interface CareerScope extends SessionScope {
	career: Career;
}

export function careerScope(scope: SessionScope, career: Career): CareerScope {
	return { account: scope.account, api: scope.api, career };
}

/**
 * Which account was in use, as marked; `otherwise` where the mark can't be read (an error): the
 * accounts are what counts, and none is taken for signed out for want of their mark. Storage that gives
 * no answer still fails the read (idb.ts).
 */
function activeMark(otherwise: string | null): Promise<{ activeAccountId: string | null }> {
	return readMeta().catch((error: unknown) => {
		if (silent(error)) throw error;
		return { activeAccountId: otherwise };
	});
}

/**
 * The accounts to show and the one in use: the one marked, or else the most recently used (a sign-out
 * that removed an account's data and not yet its mark). Where some can't be read, the one marked may be
 * one of those: it is the one in use `before`, or none is shown and the pages say so (startFailure.ts).
 */
function shown(
	{ accounts, unread }: Pick<StoredAccounts, 'accounts' | 'unread'>,
	marked: string | null,
	before: string | null = null
): { accounts: Account[]; active: string | null } {
	const listed = byLastUse(accounts);
	const here = (id: string | null) => listed.some((account) => account.id === id);
	if (here(marked)) return { accounts: listed, active: marked };
	if (unread.length === 0) return { accounts: listed, active: listed[0]?.id ?? null };
	return here(before) ? { accounts: listed, active: before } : { accounts: [], active: null };
}

export type SignInResult = { ok: true; account: Account } | { ok: false; reason: SignInFailure };

export interface CommitOnboardingInput {
	esse3: VerifiedEsse3Session;
	elearning: VerifiedElearningSession;
	/** The id onboarding staged the account under, so what it already read stays cached. */
	accountId?: string;
	affluences?: { email: string; authToken: string } | null;
	compassToken?: string | null;
	/** The CoffeecApp session signed in during onboarding, kept with the account's secrets. */
	coffeecApp?: { uid: string; accessToken: string; refreshToken: string | null } | null;
}

const CAREERS_REFRESH_MS = 24 * 60 * 60_000;

/** The demo's fixtures, which only the demo build ships. */
const demoTransport = (): Promise<typeof import('#lib/demo/transport.ts')> =>
	__DEMO__
		? import('#lib/demo/transport.ts')
		: Promise.reject(new Error('The demo is part of the demo build only'));

/**
 * The accounts signed in on this browser, the active one, and their clients. Everything here is
 * reactive: read `session.current` in a component and it follows sign-ins and switches.
 */
class Session {
	/** Most recently used first. */
	accounts = $state.raw<Account[]>([]);
	activeId = $state.raw<string | null>(null);
	/**
	 * The sign-ins that ended, by account: what is stored says so, for every tab and the next start, until
	 * the student signs in again.
	 */
	needs = $state.raw<Readonly<Record<string, readonly SignInNeed[]>>>({});
	/** Events for the shell to show, oldest first, until dismissed. */
	events = $state.raw<AccountEvent[]>([]);
	/** Whether the stored accounts have been read; until then nobody is signed in or out. */
	loaded = $state(false);
	/**
	 * The browser's storage did not answer (idb.ts): the accounts may well be there, so nobody is
	 * signed out and nothing is written; the pages say so instead (routes/(app)/+layout.ts).
	 */
	storageNotAnswering = $state(false);
	/**
	 * The browser's storage refused to open and this tab keeps it in memory (idb.ts): what it reads
	 * there is not what the browser keeps, so nothing kept outside it (the app lock's PIN) is
	 * forgotten on it.
	 */
	storageInMemory = $state(false);
	/**
	 * Not all accounts kept can be read (an error, not a storage that gives no answer): that one isn't
	 * shown, or none is, says nothing of a sign-out, until they are read (the app lock keeps its PIN).
	 */
	accountsUnread = $state(false);
	/**
	 * Why the start could not open the account in use, though it is kept: code of the app that did not
	 * arrive, or a fault. Nobody is signed out by it (startFailure.ts).
	 */
	notOpened = $state.raw<{ error: unknown } | undefined>();
	/** The start's sweep of what gone accounts left (orphans.ts): whose it was. */
	swept: Promise<string[]> | undefined;

	#apis = $state.raw<Readonly<Record<string, AccountSession>>>({});
	readonly #opening = new Map<string, Promise<AccountSession>>();
	#loading: Promise<void> | undefined;
	/** The typed passwords on their way to Esse3, by account: sent once, however often it is confirmed. */
	readonly #signingIn = new Map<string, Promise<SignInResult>>();
	/** Accounts signed out in this tab, or being: never saved again (#save). */
	readonly #leaving = new Set<string>();
	/** The student was just told that some saved data stays until the next start. */
	#toldLeftovers = false;
	#channel: BroadcastChannel | undefined;

	readonly active: Account | undefined = $derived(
		this.accounts.find((account) => account.id === this.activeId)
	);

	readonly current: SessionScope | undefined = $derived.by(() => {
		const account = this.active;
		const api = account === undefined ? undefined : this.#apis[account.id];
		return account !== undefined && api !== undefined ? { account, api } : undefined;
	});

	/** Reads the stored accounts once; every other method awaits it. */
	load(): Promise<void> {
		this.#loading ??= this.#load();
		return this.#loading;
	}

	/**
	 * Reads the accounts again after storage that gave no answer answers, or whose read failed
	 * (lib/data/storageResume.ts); true when the one in use is open, or they were read and there is none.
	 */
	async retryLoad(): Promise<boolean> {
		if (this.accountsUnread) {
			await this.#checkAccounts();
			return this.current !== undefined || (!this.accountsUnread && this.activeId === null);
		}
		if (!this.storageNotAnswering) return true;
		this.storageNotAnswering = false;
		this.#loading = undefined;
		await this.load();
		return !this.storageNotAnswering;
	}

	/**
	 * Verifies Esse3 credentials during onboarding without persisting an account yet.
	 * When `allowDuplicate` is false (adding a new account), rejects accounts already signed in.
	 */
	async verifyEsse3(
		username: string,
		password: string,
		options: { allowDuplicate?: boolean } = {}
	): Promise<{ ok: true; session: VerifiedEsse3Session } | { ok: false; reason: SignInFailure }> {
		await this.load();
		const trimmed = username.trim();
		if (trimmed === '' || password === '') return { ok: false, reason: 'bad_credentials' };
		const normalized = normalizeUsername(trimmed);
		const localPart = normalized.split('@')[0].toLowerCase();

		if (!options.allowDuplicate) {
			const dupByName = this.accounts.some(
				(acct) =>
					acct.username.split('@')[0].toLowerCase() === localPart ||
					acct.learning?.username.toLowerCase() === localPart
			);
			if (dupByName) return { ok: false, reason: 'already_signed_in' };
		}

		const { verifyEsse3SignIn } = await import('./signIn.ts');
		const transport = __DEMO__ ? (await demoTransport()).demoTransport : liveTransport;
		const result = await verifyEsse3SignIn(transport, normalized, password);
		if (!result.ok) return result;

		if (!options.allowDuplicate) {
			const dupById = this.accounts.some(
				(acct) => acct.recordUserId === result.session.user.userId
			);
			if (dupById) return { ok: false, reason: 'already_signed_in' };
		}

		return result;
	}

	/** Verifies Moodle mobile tokens obtained via the remote browser without persisting yet. */
	async verifyElearning(
		tokens: MoodleTokens
	): Promise<
		{ ok: true; session: VerifiedElearningSession } | { ok: false; reason: SignInFailure }
	> {
		await this.load();
		const { verifyMoodleTokens } = await import('./signIn.ts');
		const transport = __DEMO__ ? (await demoTransport()).demoTransport : liveTransport;
		return verifyMoodleTokens(transport, tokens);
	}

	/**
	 * The scope onboarding works in before anything is stored: the verified sign-ins as an account
	 * under `accountId`, narrowed to `careerId`. Its clients keep nothing in the vault; what its
	 * queries cache is the account's own once `completeOnboarding` commits under the same id.
	 */
	async stagedScope(
		accountId: string,
		careerId: number,
		esse3: VerifiedEsse3Session,
		elearning: () => VerifiedElearningSession | null
	): Promise<CareerScope | undefined> {
		const career = esse3.careers.find((item) => item.id === careerId);
		if (career === undefined) return undefined;
		const { stagedApi } = await import('./stagedSession.ts');
		const transport = __DEMO__ ? (await demoTransport()).demoTransport : liveTransport;
		const account: Account = {
			id: accountId,
			username: esse3.username,
			displayName: displayNameOf(esse3.user),
			recordUserId: esse3.user.userId,
			personId: esse3.user.personId ?? 0,
			fiscalCode: esse3.user.fiscalCode,
			careers: esse3.careers,
			learning: elearning()?.learning ?? null,
			createdAt: 0,
			lastUsedAt: 0,
			lastSyncedAt: 0
		};
		return { account, career, api: stagedApi(transport, esse3, elearning) };
	}

	/**
	 * Commits a completed onboarding flow (staged Esse3 + E-Learning + optional services) to the
	 * encrypted vault and activates the new account.
	 */
	async completeOnboarding(input: CommitOnboardingInput): Promise<{ account: Account }> {
		await this.load();
		// Under the lock the start's sweep takes: its secrets, written before its account record,
		// are never taken for what a gone account left (orphans.ts).
		return withLock(ACCOUNTS_LOCK, () => this.#commitOnboarding(input));
	}

	async #commitOnboarding(input: CommitOnboardingInput): Promise<{ account: Account }> {
		const since = visit();
		const transport = __DEMO__ ? (await demoTransport()).demoTransport : liveTransport;
		const { esse3, elearning, affluences, compassToken, coffeecApp } = input;
		// As stored by now as well: this page may have started without reading them (`accountsUnread`),
		// and the same student signing in again is that account, not a second one.
		const stored = await accountStore
			.accounts()
			.then(({ accounts }) => accounts)
			.catch(() => []);
		const existing = [...this.accounts, ...stored].find(
			(acct) => acct.recordUserId === esse3.user.userId
		);
		const id = existing?.id ?? input.accountId ?? randomUUID();
		// Signed out before under the same id: written again from now on.
		this.#leaving.delete(id);
		accountStore.restore(id);
		const now = Date.now();

		const account: Account = {
			id,
			username: esse3.username,
			displayName: displayNameOf(esse3.user),
			recordUserId: esse3.user.userId,
			personId: esse3.user.personId ?? 0,
			fiscalCode: esse3.user.fiscalCode,
			careers: esse3.careers,
			learning: elearning.learning,
			createdAt: existing?.createdAt ?? now,
			lastUsedAt: now,
			lastSyncedAt: now
		};

		await accountStore.signInSecrets(id, (current) => ({
			...current,
			password: esse3.password,
			esse3Jwt: esse3.esse3Jwt,
			esse3Refusal: undefined,
			wsToken: elearning.wsToken,
			privateToken: elearning.privateToken,
			keyRefusal: undefined,
			pagesRefusal: undefined,
			keyChecked: undefined,
			...(compassToken ? { compassToken } : {}),
			...(coffeecApp ? { coffeecApp } : {})
		}));
		await accountStore.saveJar(id, 'moodleWeb', []);

		if (affluences) {
			const { libraryLinks } = await import('#lib/features/library/account.svelte.ts');
			await libraryLinks.link(account, affluences.email, affluences.authToken);
		}

		// The page was left meanwhile, and the lock let go: another page may have swept what is above. The
		// student confirms once more.
		if (visit() !== since) throw new StorageNotAnswering();
		await this.#save(account);
		this.#setApi(id, await this.#createApi(account, transport));
		await this.#setMeta(id);
		forgetSignInAnyway();
		this.#met(id, 'esse3', 'moodle');
		this.#broadcast();
		// Signed in on a start that couldn't read the accounts kept: all of them are taken over now, so
		// that none stays kept unseen (a sign-out everywhere signs it out too, and the lock asks for it).
		if (this.accountsUnread) await this.#readAccounts().catch(() => undefined);
		return { account };
	}

	/**
	 * Signs a stored account in to Esse3 again with the password its student typed, without changing which
	 * account is active. The password is sent once: confirming it again meanwhile joins the same sign-in.
	 */
	reauthenticate(accountId: string, password: string): Promise<SignInResult> {
		let signingIn = this.#signingIn.get(accountId);
		if (signingIn === undefined) {
			signingIn = this.#reauthenticate(accountId, password).finally(() =>
				this.#signingIn.delete(accountId)
			);
			this.#signingIn.set(accountId, signingIn);
		}
		return signingIn;
	}

	async #reauthenticate(accountId: string, password: string): Promise<SignInResult> {
		await this.load();
		const account = this.accounts.find((item) => item.id === accountId);
		if (account === undefined) return { ok: false, reason: 'unknown' };
		if (__DEMO__) {
			await this.#signInDemo(false);
			const refreshed = this.accounts.find((item) => item.id === accountId) ?? account;
			return { ok: true, account: refreshed };
		}
		if (password === '') return { ok: false, reason: 'bad_credentials' };
		const typedAt = Date.now();
		// Under the lock the saved password is sent under: never beside it, nor beside another tab's.
		return withLock(
			`auth:${accountId}:esse3`,
			() => this.#signInAgain(account, password, typedAt),
			{ waitMs: RENEWAL_WAIT.waitMs }
		);
	}

	async #signInAgain(account: Account, password: string, typedAt: number): Promise<SignInResult> {
		const accountId = account.id;
		const secrets = await accountStore.secrets(accountId);
		if (secrets === undefined) return { ok: false, reason: 'unknown' };
		// While this waited, another tab had one typed there: accepted, or refused.
		if (secrets.password === password && secrets.esse3Refusal === undefined) {
			await this.#checkAccounts();
			return { ok: true, account: this.accounts.find((item) => item.id === accountId) ?? account };
		}
		if (secrets.esse3TypedAt !== undefined && secrets.esse3TypedAt >= typedAt) {
			return { ok: false, reason: 'bad_credentials' };
		}

		const { verifyEsse3SignIn } = await import('./signIn.ts');
		const outcome = await verifyEsse3SignIn(liveTransport, account.username, password);
		if (!outcome.ok) {
			if (outcome.reason === 'bad_credentials') {
				const esse3TypedAt = Date.now();
				await accountStore.updateSecrets(accountId, (current) => ({ ...current, esse3TypedAt }));
			}
			return outcome;
		}

		// The same username, so the same student; were Esse3 to say otherwise, nothing of it is kept. An
		// account stored without its Esse3 user is not shut out for it.
		if (account.recordUserId && outcome.session.user.userId !== account.recordUserId)
			return { ok: false, reason: 'other_account' };

		const now = Date.now();
		await accountStore.updateSecrets(accountId, (current) => ({
			...current,
			password,
			esse3Jwt: outcome.session.esse3Jwt,
			esse3Refusal: undefined,
			esse3TypedAt: undefined
		}));
		const updated = await this.#change(accountId, {
			displayName: displayNameOf(outcome.session.user),
			personId: outcome.session.user.personId ?? account.personId,
			fiscalCode: outcome.session.user.fiscalCode,
			careers: outcome.session.careers,
			lastUsedAt: now,
			lastSyncedAt: now
		});
		// Signed out meanwhile, in another tab.
		if (updated === undefined) return { ok: false, reason: 'unknown' };
		this.#apis[accountId]?.forgetRefusals();
		this.#setApi(accountId, await this.#createApi(updated, liveTransport));
		this.#met(accountId, 'esse3');
		this.#broadcast();
		return { ok: true, account: updated };
	}

	/** Re-authenticates Moodle for a stored account using tokens from the remote browser flow. */
	async reauthenticateMoodle(accountId: string, tokens: MoodleTokens): Promise<SignInResult> {
		await this.load();
		const account = this.accounts.find((item) => item.id === accountId);
		if (account === undefined) return { ok: false, reason: 'unknown' };
		const verified = await this.verifyElearning(tokens);
		if (!verified.ok) return verified;
		// Another student's sign-in (a browser still signed in to E-Learning as them): their key would
		// stand under this account, with their courses and messages. Nothing of it is kept. An account
		// that kept no E-Learning user of its own (an older one) is not shut out for it.
		if (account.learning && account.learning.userId !== verified.session.learning.userId) {
			return { ok: false, reason: 'other_account' };
		}

		await accountStore.updateSecrets(accountId, (current) => ({
			...current,
			wsToken: verified.session.wsToken,
			privateToken: verified.session.privateToken,
			keyRefusal: undefined,
			pagesRefusal: undefined,
			keyChecked: undefined
		}));
		await accountStore.emptyJar(accountId, 'moodleWeb');
		const updated = await this.#change(accountId, {
			learning: verified.session.learning,
			lastUsedAt: Date.now()
		});
		if (updated === undefined) return { ok: false, reason: 'unknown' };
		const transport = __DEMO__ ? (await demoTransport()).demoTransport : liveTransport;
		this.#setApi(accountId, await this.#createApi(updated, transport));
		this.#met(accountId, 'moodle');
		this.#broadcast();
		return { ok: true, account: updated };
	}

	/**
	 * Removes the accounts kept that couldn't be read (`accountsUnread`), read or not: a PIN forgotten
	 * costs every account it protects, those this page couldn't show as well. Not one another tab is
	 * signing in under way (it holds its onboarding's lock), and under the lock sign-ins commit under.
	 * Once all is removed nobody is left, and the lock goes; a removal that fails throws, and the mark
	 * stays. Nothing where the accounts were read.
	 */
	async signOutUnseen(): Promise<void> {
		if (!this.accountsUnread) return;
		await withLock(ACCOUNTS_LOCK, async () => {
			const staged = (await onboardings()) ?? new Set<string>();
			const listed = await Promise.all([
				idbKeys('vault', 'acct/'),
				idbKeys('cache', 'acct/')
			]).catch(() => undefined);
			// Not even the keys can be listed: all of it goes, unless a sign-in under way would go with it.
			if (listed === undefined) {
				if (staged.size > 0) throw new Error('A sign-in is under way in another tab');
				await idbDeletePrefix('vault', 'acct/');
				await cache.remove(['acct'], { strict: true });
				forgetAllLocalTraces(staged);
				return;
			}
			const ids = new Set(listed.flat().flatMap((key) => /^acct\/([^/]+)\//.exec(key)?.[1] ?? []));
			for (const id of ids) {
				if (staged.has(id)) continue;
				await idbDeletePrefix('vault', `acct/${id}/`);
				await cache.remove(accountPrefix(id), { strict: true });
				forgetLocalTraces(id);
			}
		});
		this.accountsUnread = false;
		this.#broadcast();
	}

	/**
	 * Removes the account and everything kept for it: data, tokens, cookies, cached queries. The
	 * demo build has only the demo account, which starts over instead.
	 */
	async signOut(accountId: string): Promise<void> {
		await this.load();
		// Storage that gives no answer: nothing can be removed, and nothing claims it was.
		if (this.storageNotAnswering) throw new StorageNotAnswering();
		if (!this.accounts.some((item) => item.id === accountId)) return;
		if (__DEMO__) return this.#restartDemo(accountId);
		// No write of the account's starts from now on (a save, a token renewed, a page fetched), and
		// those under way end first, 5 s at most: none puts back what goes (accountWrites.ts).
		this.#leaving.add(accountId);
		// Nor does a record of its own (favourites, history) write the changes it keeps meanwhile.
		const records = await holdRecords(keyString(accountPrefix(accountId)));
		let wiping: Promise<void> | undefined;
		try {
			await accountStore.retire(accountId);
			// The vault part first (account, password, tokens): storage that fails or gives no answer
			// here leaves the account signed in, nothing else touched, and the error goes to the caller.
			// 5 s at most: past it the sign-out has failed, and says so (should the wipe still end later,
			// the account is gone at the next start, all of it).
			wiping = accountStore.wipe(accountId);
			if (!(await atMost(wiping)).ended) {
				const silent = await silentTab();
				// Asking the other tabs takes a moment: the wipe may have ended meanwhile, and then it is done.
				if (!(await atMost(wiping, 0)).ended)
					throw silent ? new AnotherTabSilent() : new StorageNotAnswering();
			}
		} catch (error) {
			this.#leaving.delete(accountId);
			accountStore.restore(accountId);
			// It may still be wiped: nothing more is written of it before the accounts are read after that,
			// or a token renewed later would put part of it back.
			if (wiping && silent(error)) void this.#checkAccounts(wiping);
			records.release();
			throw error;
		}
		// The vault part is gone: the sign-out is done, whatever the pages and records do next. Those
		// that will not go now go at the next start (orphans.ts), and the student is told so.
		records.discard();
		// 5 s at most for them too: past it they are left for the sweep, as a removal that fails is.
		const removed = await atMost(
			cache.remove(accountPrefix(accountId), { strict: true }).then(
				() => true,
				() => false
			)
		);
		const leftOver = !(removed.ended && removed.value);
		const remaining = this.accounts.filter((item) => item.id !== accountId);
		const next = this.activeId === accountId ? (remaining[0]?.id ?? null) : this.activeId;
		this.#setApi(accountId, undefined);
		this.#met(accountId, 'esse3', 'moodle');
		forgetLocalTraces(accountId);
		this.accounts = remaining;
		this.events = this.events.filter((event) => event.accountId !== accountId);
		// A mark that gets no answer, or none in 5 s, still names the removed account: every start and
		// every other tab passes over it (#load, #reload).
		this.activeId = next;
		// The mark alone: a write that ends late must not set the account in use back over a sign-in made since.
		await atMost(writeMeta({ activeAccountId: next }).catch(() => undefined));
		this.#broadcast();
		// Told once, also where several accounts sign out together (the lock screen's "all accounts").
		if (leftOver && !this.#toldLeftovers) {
			this.#toldLeftovers = true;
			setTimeout(() => (this.#toldLeftovers = false), 10_000);
			toast.show({ message: m.common_signout_leftovers(), tone: 'info', afterLock: 'anyone' });
		}
		if (next === null) return;
		const opened = await atMost(
			this.#open(next).then(
				() => undefined,
				(error: unknown) => error
			)
		);
		if (opened.ended && opened.value === undefined) return;
		// Not opened (no answer, a failure, or none in 5 s): the other account opens once storage
		// answers again (retryLoad reads it as a start does).
		this.activeId = null;
		if (!opened.ended || silent(opened.value)) this.storageNotAnswering = true;
	}

	async switchAccount(accountId: string): Promise<void> {
		await this.load();
		const account = this.accounts.find((item) => item.id === accountId);
		if (account === undefined) throw new Error(`No account ${accountId}`);
		if ((await this.#change(accountId, { lastUsedAt: Date.now() })) === undefined)
			throw new Error(`Signed out meanwhile: ${accountId}`);
		await this.#open(accountId);
		await this.#setMeta(accountId);
		this.#broadcast();
	}

	/** Re-reads the careers from Esse3 and reports what changed as events. */
	async refreshCareers(accountId: string): Promise<void> {
		const api = await this.apiFor(accountId);
		const [sessionInfo, careers, segments] = await Promise.all([
			api.esse3.auth.login(),
			api.esse3.careers.getCareers(),
			api.esse3.transcript.getCareerSegments({ optionalFields: 'tipoCorsoCod' }).catch(() => [])
		]);
		await accountsChecked();
		const account = this.accounts.find((item) => item.id === accountId);
		const refreshed = toCareers(careers, segments);
		if (account === undefined || refreshed.length === 0) return;
		const events = reconcileCareers(accountId, account.careers, refreshed);
		await this.#change(accountId, {
			displayName: displayNameOf(sessionInfo.user),
			careers: refreshed,
			lastSyncedAt: Date.now()
		});
		for (const event of events) this.#emit(event);
		this.#broadcast();
	}

	/** The clients of any signed-in account; `current.api` is the active one's. */
	async apiFor(accountId: string): Promise<AccountApi> {
		await this.load();
		return this.#apis[accountId] ?? (await this.#openApi(accountId));
	}

	dismissEvent(event: AccountEvent): void {
		this.events = this.events.filter((item) => item !== event);
	}

	async #load(): Promise<void> {
		const started = limitStart();
		const since = visit();
		let answered = true;
		let read = false;
		let dropped: string[] = [];
		try {
			const [stored, meta] = await Promise.all([accountStore.accounts(), activeMark(null)]);
			read = true;
			dropped = stored.incomplete;
			const { accounts, active } = shown(stored, meta.activeAccountId);
			this.accountsUnread = stored.unread.length > 0;
			this.accounts = accounts;
			this.needs = stored.needs;
			if (active !== null) {
				await this.#openApi(active);
				this.activeId = active;
				this.#refreshCareersDaily(active);
			} else if (__DEMO__ && !this.accountsUnread) {
				await this.#signInDemo(true);
			}
		} catch (error) {
			// Storage that does not answer, or can't be read, is not known to be empty: nothing is decided
			// on it, and the pages say so. An account that was read and does not open is no sign-out either.
			if (silent(error)) {
				answered = false;
				this.storageNotAnswering = true;
			} else if (!read) this.accountsUnread = true;
			else this.notOpened = { error };
		} finally {
			if (answered) {
				this.storageInMemory = await idbVolatile().catch(() => false);
				this.loaded = true;
			}
			started();
		}
		// What gone accounts left, swept once the accounts were read from storage that keeps them.
		if (read && !this.storageInMemory) this.swept = this.#sweep(dropped.length > 0).catch(() => []);
		if (!answered) return;
		if (typeof BroadcastChannel !== 'undefined') {
			this.#channel = new BroadcastChannel('mybicocca-session');
			this.#channel.onmessage = (event: MessageEvent<unknown>) => {
				// Another tab asking who is there (silentTabs.ts): answered, and nothing changed.
				if (isPing(event.data)) return this.#channel?.postMessage(pong(event.data));
				if ((event.data as { type?: unknown } | null)?.type === 'pong') return;
				void this.#checkAccounts();
			};
		}
		if (typeof window !== 'undefined') {
			// Back from the browser's cache, where no message of another tab's arrived.
			window.addEventListener('pageshow', (event) => {
				if (event.persisted) void this.#checkAccounts();
			});
			// Put aside while they were read: what was read may be of before.
			if (visit() !== since) void this.#checkAccounts();
		}
	}

	/**
	 * Removes what no account owns, and the incomplete ones with all that is theirs: their records first,
	 * under the lock sign-in commits under, then the rest as what a gone account left.
	 */
	async #sweep(incomplete: boolean): Promise<string[]> {
		if (incomplete) await withLock(ACCOUNTS_LOCK, () => accountStore.forgetIncomplete());
		const swept = await sweepOrphans();
		for (const id of swept) forgetLocalTraces(id);
		return swept;
	}

	/**
	 * Another page may have changed the accounts: they are read again, once `after` has ended, and nothing
	 * is written of any before (accountWrites.ts). Storage that gives no answer is asked again once it does.
	 */
	#checkAccounts(after?: Promise<unknown>): Promise<void> {
		return checkAccounts(async () => {
			await after?.catch(() => undefined);
			await this.#readAccounts().catch((error: unknown) => {
				// With none shown here no write waits to know whether its account is: a sign-in's goes on.
				if (silent(error) || this.accounts.length > 0) throw error;
			});
		})
			.then(async () => {
				if (this.activeId !== null) await this.apiFor(this.activeId);
			})
			.catch((error: unknown) => {
				if (silent(error)) void storageAnswered().then(() => this.#checkAccounts());
			});
	}

	async #readAccounts(): Promise<void> {
		const [stored, meta] = await Promise.all([accountStore.accounts(), activeMark(this.activeId)]);
		const { needs, unread } = stored;
		this.accountsUnread = unread.length > 0;
		// One shown here whose record no longer reads is still kept: it stays as it is.
		const kept = this.accounts.filter(({ id }) => unread.includes(id));
		const accounts = [...stored.accounts, ...kept];
		const ids = new Set(accounts.map((account) => account.id));
		// Signed out in another page: nothing this one still does may put part of them back.
		for (const { id } of this.accounts) if (!ids.has(id)) void holdAccount(id);
		for (const id of ids) if (!this.#leaving.has(id)) accountStore.restore(id);
		for (const id of Object.keys(this.#apis)) if (!ids.has(id)) this.#setApi(id, undefined);
		// One being signed out here stays as it is shown until that is done, and is not shown again after.
		const here = new Set(this.accounts.map((account) => account.id));
		const now = shown(
			{ accounts: accounts.filter(({ id }) => !this.#leaving.has(id) || here.has(id)), unread },
			meta.activeAccountId,
			this.activeId
		);
		this.accounts = now.accounts;
		this.activeId = now.active;
		// Signed in again in another page: what failed here for want of it loads again.
		const met = Object.keys(this.needs).filter((id) =>
			this.needs[id].some((need) => !needs[id]?.includes(need))
		);
		this.needs = needs;
		for (const id of met) if (ids.has(id)) cache.invalidate(accountPrefix(id));
	}

	/** Signs into the demo account, whose every request the demo fixtures answer. */
	#signInDemo(activates: boolean): Promise<void> {
		return withLock(ACCOUNTS_LOCK, () => this.#commitDemo(activates));
	}

	async #commitDemo(activates: boolean): Promise<void> {
		const since = visit();
		const demo = await demoTransport();
		const { verifyEsse3SignIn, verifyMoodleTokens } = await import('./signIn.ts');
		const [esse3, elearning] = await Promise.all([
			verifyEsse3SignIn(demo.demoTransport, demo.DEMO_USERNAME, demo.DEMO_PASSWORD),
			verifyMoodleTokens(demo.demoTransport, demo.demoMoodleTokens())
		]);
		if (!esse3.ok || !elearning.ok) return;
		const existing = this.accounts.find((acct) => acct.recordUserId === esse3.session.user.userId);
		const id = existing?.id ?? randomUUID();
		// Signed out before under the same id: written again from now on.
		this.#leaving.delete(id);
		accountStore.restore(id);
		const now = Date.now();
		const account: Account = {
			id,
			username: esse3.session.username,
			displayName: displayNameOf(esse3.session.user),
			recordUserId: esse3.session.user.userId,
			personId: esse3.session.user.personId ?? 0,
			fiscalCode: esse3.session.user.fiscalCode,
			careers: esse3.session.careers,
			learning: elearning.session.learning,
			createdAt: existing?.createdAt ?? now,
			lastUsedAt: now,
			lastSyncedAt: now
		};
		await accountStore.signInSecrets(id, (current) => ({
			...current,
			password: demo.DEMO_PASSWORD,
			esse3Jwt: esse3.session.esse3Jwt,
			wsToken: elearning.session.wsToken,
			privateToken: elearning.session.privateToken
		}));
		// MoodleSession is minted lazily via mobile autologin on first web-session use.
		await accountStore.saveJar(id, 'moodleWeb', []);
		// As in #commitOnboarding: left meanwhile, what is above may be gone.
		if (visit() !== since) throw new StorageNotAnswering();
		await this.#save(account);
		this.#setApi(id, await this.#createApi(account, demo.demoTransport));
		if (activates) await this.#setMeta(id);
		this.#broadcast();
	}

	/** Forgets everything the demo changed; the reload signs into it afresh, as a first visit. */
	async #restartDemo(accountId: string): Promise<void> {
		await Promise.all([
			cache.remove(['acct']),
			cache.remove(['public']),
			cache.remove(['device']),
			accountStore.wipe(accountId)
		]);
		(await demoTransport()).resetDemo();
		location.reload();
	}

	/** Makes `accountId` the active account, with its clients open. */
	async #open(accountId: string): Promise<void> {
		await this.#openApi(accountId);
		this.activeId = accountId;
	}

	/** The account's clients, opened once however many callers ask for them at the same time. */
	#openApi(accountId: string): Promise<AccountSession> {
		const opened = this.#apis[accountId];
		if (opened !== undefined) return Promise.resolve(opened);
		let opening = this.#opening.get(accountId);
		if (opening === undefined) {
			opening = (async () => {
				const account = this.accounts.find((item) => item.id === accountId);
				if (account === undefined) throw new Error(`No account ${accountId}`);
				import('./accountSession.ts').catch(() => undefined);
				const transport = __DEMO__ ? (await demoTransport()).demoTransport : liveTransport;
				const api = await this.#createApi(account, transport);
				this.#setApi(accountId, api);
				return api;
			})().finally(() => this.#opening.delete(accountId));
			this.#opening.set(accountId, opening);
		}
		return opening;
	}

	async #createApi(account: Account, transport: Transport): Promise<AccountSession> {
		const accountId = account.id;
		const { AccountSession } = await import('./accountSession.ts');
		return AccountSession.open({
			transport,
			account: () => this.accounts.find((item) => item.id === accountId) ?? account,
			onReauthRequired: (service) => this.#need(accountId, service),
			onLearning: (learning) => void this.#learnt(accountId, learning)
		});
	}

	/** Keeps the Moodle identity a later Moodle login found. */
	async #learnt(accountId: string, learning: LearningIdentity): Promise<void> {
		if (await this.#change(accountId, { learning })) this.#broadcast();
	}

	/** A sign-in of the account ended: shown once, however often it is found so. */
	#need(accountId: string, need: SignInNeed): void {
		const known = this.needs[accountId] ?? [];
		if (known.includes(need)) return;
		const order: SignInNeed[] = ['esse3', 'moodle'];
		const needs = order.filter((item) => item === need || known.includes(item));
		this.needs = { ...this.needs, [accountId]: needs };
		// The active account's is asked for in place (ReauthPrompt); the others' said once.
		if (known.length === 0 && accountId !== this.activeId) {
			this.#emit({ type: 'reauth_required', accountId });
		}
		this.#broadcast();
	}

	/** The student signed in again, or the account is gone. */
	#met(accountId: string, ...met: SignInNeed[]): void {
		const { [accountId]: known = [], ...others } = this.needs;
		const left = known.filter((need) => !met.includes(need));
		this.needs = left.length > 0 ? { ...others, [accountId]: left } : others;
	}

	#emit(event: AccountEvent): void {
		this.events = [...this.events, event];
	}

	#refreshCareersDaily(accountId: string): void {
		const account = this.accounts.find((item) => item.id === accountId);
		if (account !== undefined && Date.now() - account.lastSyncedAt > CAREERS_REFRESH_MS) {
			this.refreshCareers(accountId).catch(() => undefined);
		}
	}

	/** Puts `api` in the place of the account's clients, retiring the ones it replaces. */
	#setApi(accountId: string, api: AccountSession | undefined): void {
		const previous = this.#apis[accountId];
		if (previous === api) return;
		previous?.retire();
		if (api === undefined) previous?.forgetRefusals();
		const next = Object.fromEntries(Object.entries(this.#apis).filter(([id]) => id !== accountId));
		if (api !== undefined) next[accountId] = api;
		this.#apis = next;
	}

	/**
	 * Changes the account as it is now, not as it was before a request or before another page changed it.
	 * Undefined, and nothing written, for one signed out, being signed out or no longer here.
	 */
	async #change(id: string, changes: Partial<Account>): Promise<Account | undefined> {
		await accountsChecked();
		const account = this.accounts.find((item) => item.id === id);
		if (account === undefined || this.#leaving.has(id)) return undefined;
		const changed = { ...account, ...changes };
		try {
			// Another tab signed it out, and this one is yet to hear of it.
			if (!(await accountStore.changeAccount(changed))) return undefined;
		} catch (error) {
			// Perhaps made later: shown then as it is stored.
			if (silent(error)) void storageAnswered().then(() => this.#checkAccounts());
			throw error;
		}
		this.#show(changed);
		return changed;
	}

	/** Stores an account signed in just now, and shows it. */
	async #save(account: Account): Promise<void> {
		if (this.#leaving.has(account.id)) return;
		await accountStore.saveAccount(account);
		this.#show(account);
	}

	/** Shows the account as stored; not one signed out, or being signed out, meanwhile. */
	#show(account: Account): void {
		const { id } = account;
		if (this.#leaving.has(id)) return;
		this.accounts = byLastUse([...this.accounts.filter((item) => item.id !== id), account]);
	}

	/** Stored first, then shown: storage that gives no answer leaves the account in use as it was. */
	async #setMeta(activeId: string | null): Promise<void> {
		await writeMeta({ activeAccountId: activeId });
		this.activeId = activeId;
	}

	#broadcast(): void {
		this.#channel?.postMessage('changed');
	}
}

function byLastUse(accounts: readonly Account[]): Account[] {
	return [...accounts].sort((a, b) => b.lastUsedAt - a.lastUsedAt);
}

export const session = new Session();
