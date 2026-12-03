import { liveTransport, type Transport } from '#lib/api/transport.ts';
import type { MoodleTokens } from '#lib/api/auth/moodleAuth.ts';
import {
	defaultCareerId,
	displayNameOf,
	needsCareerPick,
	normalizeUsername,
	reconcileCareers,
	toCareers,
	type Account,
	type AccountEvent,
	type Career,
	type LearningIdentity
} from './account.ts';
import type { AccountApi, AccountSession } from './accountSession.ts';
import { accountStore, readMeta, writeMeta } from './accountStore.ts';
import { accountPrefix } from './keys.ts';
import { cache } from './query.svelte.ts';
import type { SignInFailure, VerifiedElearningSession, VerifiedEsse3Session } from './signIn.ts';

export type { AccountApi } from './accountSession.ts';
export type { VerifiedElearningSession, VerifiedEsse3Session } from './signIn.ts';

/** The signed-in context a page works in: the active account, its selected career, its clients. */
export interface SessionScope {
	account: Account;
	career: Career;
	api: AccountApi;
}

export type SignInResult =
	| {
			ok: true;
			account: Account;
			needsCareerPick: boolean;
	  }
	| { ok: false; reason: SignInFailure };

export interface CommitOnboardingInput {
	esse3: VerifiedEsse3Session;
	elearning: VerifiedElearningSession;
	remember: boolean;
	/** The id onboarding staged the account under, so what it already read stays cached. */
	accountId?: string;
	/** The career picked in onboarding; without one the default is taken and may ask for a pick. */
	careerId?: number;
	affluences?: { email: string; authToken: string } | null;
	compassToken?: string | null;
}

const CAREERS_REFRESH_MS = 24 * 60 * 60_000;

/** The demo's fixtures, which only the demo build ships. */
const demoTransport = (): Promise<typeof import('#lib/demo/transport.ts')> =>
	__DEMO__
		? import('#lib/demo/transport.ts')
		: Promise.reject(new Error('The demo is part of the demo build only'));

/**
 * The accounts signed in on this browser, the active one, and their clients. Everything here is
 * reactive: read `session.current` in a component and it follows sign-ins, switches and picks.
 */
class Session {
	/** Most recently used first. */
	accounts = $state.raw<Account[]>([]);
	activeId = $state.raw<string | null>(null);
	/** Accounts whose careers wait for a pick. */
	pendingPicks = $state.raw<string[]>([]);
	/** Events for the shell to show, oldest first, until dismissed. */
	events = $state.raw<AccountEvent[]>([]);
	/** Whether the stored accounts have been read; until then nobody is signed in or out. */
	loaded = $state(false);

	#apis = $state.raw<Readonly<Record<string, AccountSession>>>({});
	readonly #opening = new Map<string, Promise<AccountSession>>();
	#loading: Promise<void> | undefined;
	/** Passwords not to remember, known to this tab only. */
	#passwords: Record<string, string> = {};
	#channel: BroadcastChannel | undefined;

	readonly active: Account | undefined = $derived(
		this.accounts.find((account) => account.id === this.activeId)
	);

	readonly career: Career | undefined = $derived(
		this.active?.careers.find((career) => career.id === this.active?.selectedCareerId)
	);

	/** Whether the active account must pick a career before the app opens. */
	readonly needsCareerPick: boolean = $derived(
		this.active !== undefined && this.pendingPicks.includes(this.active.id)
	);

	readonly current: SessionScope | undefined = $derived.by(() => {
		const account = this.active;
		const career = this.career;
		const api = account === undefined ? undefined : this.#apis[account.id];
		return account !== undefined &&
			career !== undefined &&
			api !== undefined &&
			!this.needsCareerPick
			? { account, career, api }
			: undefined;
	});

	/** Reads the stored accounts once; every other method awaits it. */
	load(): Promise<void> {
		this.#loading ??= this.#load();
		return this.#loading;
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
	 * under `accountId`, with `careerId` selected. Its clients keep nothing in the vault; what its
	 * queries cache is the account's own once `completeOnboarding` commits under the same id.
	 */
	async stagedScope(
		accountId: string,
		careerId: number,
		esse3: VerifiedEsse3Session,
		elearning: () => VerifiedElearningSession | null
	): Promise<SessionScope | undefined> {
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
			selectedCareerId: careerId,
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
	async completeOnboarding(input: CommitOnboardingInput): Promise<{
		account: Account;
		needsCareerPick: boolean;
	}> {
		await this.load();
		const transport = __DEMO__ ? (await demoTransport()).demoTransport : liveTransport;
		const { esse3, elearning, remember, affluences, compassToken } = input;
		const existing = this.accounts.find((acct) => acct.recordUserId === esse3.user.userId);
		const id = existing?.id ?? input.accountId ?? crypto.randomUUID();
		const now = Date.now();
		const picked = esse3.careers.find((career) => career.id === input.careerId)?.id;
		const kept =
			existing !== undefined &&
			esse3.careers.some((career) => career.id === existing.selectedCareerId);

		const account: Account = {
			id,
			username: esse3.username,
			displayName: displayNameOf(esse3.user),
			recordUserId: esse3.user.userId,
			personId: esse3.user.personId ?? 0,
			fiscalCode: esse3.user.fiscalCode,
			careers: esse3.careers,
			selectedCareerId:
				picked ?? (kept ? existing.selectedCareerId : defaultCareerId(esse3.careers)),
			learning: elearning.learning,
			createdAt: existing?.createdAt ?? now,
			lastUsedAt: now,
			lastSyncedAt: now
		};

		await accountStore.updateSecrets(id, (current) => ({
			...current,
			...(remember ? { password: esse3.password } : {}),
			esse3Jwt: esse3.esse3Jwt,
			wsToken: elearning.wsToken,
			privateToken: elearning.privateToken ?? current.privateToken ?? null,
			...(compassToken ? { compassToken } : {})
		}));
		await accountStore.saveJar(id, 'moodleWeb', []);
		if (remember) delete this.#passwords[id];
		else this.#passwords[id] = esse3.password;

		if (affluences) {
			const { libraryLinks } = await import('#lib/features/library/account.svelte.ts');
			await libraryLinks.link(account, affluences.email, affluences.authToken);
		}

		await this.#save(account);
		const pick = picked === undefined && existing === undefined && needsCareerPick(esse3.careers);
		this.#setApi(id, await this.#createApi(account, transport));
		const pending = this.pendingPicks.filter((item) => item !== id);
		await this.#setMeta(id, pick ? [...pending, id] : pending);
		this.events = this.events.filter(
			(event) => !(event.accountId === id && event.type === 'reauth_required')
		);
		this.#broadcast();
		return { account, needsCareerPick: pick };
	}

	/**
	 * Re-authenticates Esse3 for a stored account when its credentials stopped working, without
	 * changing which account is active.
	 */
	async reauthenticate(
		accountId: string,
		password: string,
		remember: boolean
	): Promise<SignInResult> {
		await this.load();
		const account = this.accounts.find((item) => item.id === accountId);
		if (account === undefined) return { ok: false, reason: 'unknown' };
		if (__DEMO__) {
			await this.#signInDemo(false);
			const refreshed = this.accounts.find((item) => item.id === accountId) ?? account;
			return { ok: true, account: refreshed, needsCareerPick: false };
		}
		if (password === '') return { ok: false, reason: 'bad_credentials' };

		const { verifyEsse3SignIn } = await import('./signIn.ts');
		const outcome = await verifyEsse3SignIn(liveTransport, account.username, password);
		if (!outcome.ok) return outcome;

		const now = Date.now();
		const kept = outcome.session.careers.some((c) => c.id === account.selectedCareerId);
		const updated: Account = {
			...account,
			displayName: displayNameOf(outcome.session.user),
			personId: outcome.session.user.personId ?? account.personId,
			fiscalCode: outcome.session.user.fiscalCode,
			careers: outcome.session.careers,
			selectedCareerId: kept ? account.selectedCareerId : defaultCareerId(outcome.session.careers),
			lastUsedAt: now,
			lastSyncedAt: now
		};

		await accountStore.updateSecrets(accountId, (current) => ({
			...current,
			...(remember ? { password } : { password: undefined }),
			esse3Jwt: outcome.session.esse3Jwt
		}));
		if (remember) delete this.#passwords[accountId];
		else this.#passwords[accountId] = password;
		await this.#save(updated);
		this.#setApi(accountId, await this.#createApi(updated, liveTransport));
		this.events = this.events.filter(
			(event) =>
				!(
					event.accountId === accountId &&
					event.type === 'reauth_required' &&
					(event.service === undefined || event.service === 'esse3')
				)
		);
		this.#broadcast();
		return { ok: true, account: updated, needsCareerPick: false };
	}

	/** Re-authenticates Moodle for a stored account using tokens from the remote browser flow. */
	async reauthenticateMoodle(accountId: string, tokens: MoodleTokens): Promise<SignInResult> {
		await this.load();
		const account = this.accounts.find((item) => item.id === accountId);
		if (account === undefined) return { ok: false, reason: 'unknown' };
		const verified = await this.verifyElearning(tokens);
		if (!verified.ok) return verified;

		const updated: Account = {
			...account,
			learning: verified.session.learning,
			lastUsedAt: Date.now()
		};
		await accountStore.updateSecrets(accountId, (current) => ({
			...current,
			wsToken: verified.session.wsToken,
			privateToken: verified.session.privateToken ?? current.privateToken ?? null
		}));
		await accountStore.saveJar(accountId, 'moodleWeb', []);
		await this.#save(updated);
		const transport = __DEMO__ ? (await demoTransport()).demoTransport : liveTransport;
		this.#setApi(accountId, await this.#createApi(updated, transport));
		this.events = this.events.filter(
			(event) =>
				!(
					event.accountId === accountId &&
					event.type === 'reauth_required' &&
					(event.service === 'moodle' || event.service === 'moodleWeb')
				)
		);
		this.#broadcast();
		return { ok: true, account: updated, needsCareerPick: false };
	}

	/** Whether the account keeps its password on this device, for silent re-logins. */
	async remembers(accountId: string): Promise<boolean> {
		return (await accountStore.secrets(accountId)).password !== undefined;
	}

	/**
	 * Removes the account and everything kept for it: data, tokens, cookies, cached queries. The
	 * demo build has only the demo account, which starts over instead.
	 */
	async signOut(accountId: string): Promise<void> {
		await this.load();
		if (!this.accounts.some((item) => item.id === accountId)) return;
		if (__DEMO__) return this.#restartDemo(accountId);
		this.#setApi(accountId, undefined);
		delete this.#passwords[accountId];
		const remaining = this.accounts.filter((item) => item.id !== accountId);
		const next = this.activeId === accountId ? (remaining[0]?.id ?? null) : this.activeId;
		this.accounts = remaining;
		this.events = this.events.filter((event) => event.accountId !== accountId);
		await this.#setMeta(
			next,
			this.pendingPicks.filter((id) => id !== accountId)
		);
		await Promise.all([cache.remove(accountPrefix(accountId)), accountStore.wipe(accountId)]);
		if (next !== null) await this.#open(next);
		this.#broadcast();
	}

	async switchAccount(accountId: string): Promise<void> {
		await this.load();
		const account = this.accounts.find((item) => item.id === accountId);
		if (account === undefined) throw new Error(`No account ${accountId}`);
		await this.#save({ ...account, lastUsedAt: Date.now() });
		await this.#open(accountId);
		await this.#setMeta(accountId, this.pendingPicks);
		this.#broadcast();
	}

	async selectCareer(accountId: string, careerId: number): Promise<void> {
		await this.load();
		const account = this.accounts.find((item) => item.id === accountId);
		if (account === undefined || !account.careers.some((career) => career.id === careerId)) {
			throw new Error(`Career ${careerId} is not part of account ${accountId}`);
		}
		await this.#save({ ...account, selectedCareerId: careerId, lastUsedAt: Date.now() });
		await this.#setMeta(
			this.activeId,
			this.pendingPicks.filter((id) => id !== accountId)
		);
		this.#broadcast();
	}

	/**
	 * Re-reads the careers from Esse3 and reports what changed as events; a selected career that
	 * vanished is replaced by the default one.
	 */
	async refreshCareers(accountId: string): Promise<void> {
		const api = await this.apiFor(accountId);
		const [sessionInfo, careers, segments] = await Promise.all([
			api.esse3.auth.login(),
			api.esse3.careers.getCareers(),
			api.esse3.transcript.getCareerSegments({ optionalFields: 'tipoCorsoCod' }).catch(() => [])
		]);
		const account = this.accounts.find((item) => item.id === accountId);
		const refreshed = toCareers(careers, segments);
		if (account === undefined || refreshed.length === 0) return;
		const events = reconcileCareers(
			accountId,
			account.careers,
			refreshed,
			account.selectedCareerId
		);
		const missing = events.some((event) => event.type === 'selected_career_missing');
		await this.#save({
			...account,
			displayName: displayNameOf(sessionInfo.user),
			careers: refreshed,
			selectedCareerId: missing ? defaultCareerId(refreshed) : account.selectedCareerId,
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
		try {
			const [accounts, meta] = await Promise.all([accountStore.accounts(), readMeta()]);
			this.accounts = byLastUse(accounts);
			this.pendingPicks = meta.careerPickPending;
			const active = accounts.some((account) => account.id === meta.activeAccountId)
				? meta.activeAccountId
				: null;
			if (active !== null) {
				await this.#openApi(active);
				this.activeId = active;
				this.#refreshCareersDaily(active);
			} else if (__DEMO__) {
				await this.#signInDemo(true);
			}
		} catch {
			// Storage that can't be read leaves the app signed out rather than blank; signing in works.
		} finally {
			this.loaded = true;
		}
		if (typeof BroadcastChannel !== 'undefined') {
			this.#channel = new BroadcastChannel('mybicocca-session');
			this.#channel.onmessage = () => void this.#reload();
		}
	}

	/** Another tab changed the accounts: read them again. */
	async #reload(): Promise<void> {
		const [accounts, meta] = await Promise.all([accountStore.accounts(), readMeta()]);
		const ids = new Set(accounts.map((account) => account.id));
		for (const id of Object.keys(this.#apis)) if (!ids.has(id)) this.#setApi(id, undefined);
		this.accounts = byLastUse(accounts);
		this.pendingPicks = meta.careerPickPending;
		this.activeId =
			meta.activeAccountId !== null && ids.has(meta.activeAccountId) ? meta.activeAccountId : null;
		if (this.activeId !== null) await this.apiFor(this.activeId);
	}

	/** Signs into the demo account, whose every request the demo fixtures answer. */
	async #signInDemo(activates: boolean): Promise<void> {
		const demo = await demoTransport();
		const { verifyEsse3SignIn, verifyMoodleTokens } = await import('./signIn.ts');
		const [esse3, elearning] = await Promise.all([
			verifyEsse3SignIn(demo.demoTransport, demo.DEMO_USERNAME, demo.DEMO_PASSWORD),
			verifyMoodleTokens(demo.demoTransport, demo.demoMoodleTokens())
		]);
		if (!esse3.ok || !elearning.ok) return;
		const existing = this.accounts.find((acct) => acct.recordUserId === esse3.session.user.userId);
		const id = existing?.id ?? crypto.randomUUID();
		const now = Date.now();
		const account: Account = {
			id,
			username: esse3.session.username,
			displayName: displayNameOf(esse3.session.user),
			recordUserId: esse3.session.user.userId,
			personId: esse3.session.user.personId ?? 0,
			fiscalCode: esse3.session.user.fiscalCode,
			careers: esse3.session.careers,
			selectedCareerId: defaultCareerId(esse3.session.careers),
			learning: elearning.session.learning,
			createdAt: existing?.createdAt ?? now,
			lastUsedAt: now,
			lastSyncedAt: now
		};
		await accountStore.updateSecrets(id, (current) => ({
			...current,
			password: demo.DEMO_PASSWORD,
			esse3Jwt: esse3.session.esse3Jwt,
			wsToken: elearning.session.wsToken,
			privateToken: elearning.session.privateToken
		}));
		// MoodleSession is minted lazily via mobile autologin on first web-session use.
		await accountStore.saveJar(id, 'moodleWeb', []);
		await this.#save(account);
		this.#setApi(id, await this.#createApi(account, demo.demoTransport));
		if (activates) {
			await this.#setMeta(
				id,
				this.pendingPicks.filter((item) => item !== id)
			);
		}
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
		const password = this.#passwords[accountId];
		const { AccountSession } = await import('./accountSession.ts');
		return AccountSession.open({
			transport,
			account: () => this.accounts.find((item) => item.id === accountId) ?? account,
			...(password === undefined ? {} : { password }),
			onReauthRequired: (service) => this.#emit({ type: 'reauth_required', accountId, service }),
			onLearning: (learning) => void this.#learnt(accountId, learning)
		});
	}

	/** Keeps the Moodle identity a later Moodle login found. */
	async #learnt(accountId: string, learning: LearningIdentity): Promise<void> {
		const account = this.accounts.find((item) => item.id === accountId);
		if (account === undefined) return;
		await this.#save({ ...account, learning });
		this.#broadcast();
	}

	#emit(event: AccountEvent): void {
		const repeated =
			event.type === 'reauth_required' &&
			this.events.some(
				(item) =>
					item.type === event.type &&
					item.accountId === event.accountId &&
					item.service === event.service
			);
		if (!repeated) this.events = [...this.events, event];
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
		const next = Object.fromEntries(Object.entries(this.#apis).filter(([id]) => id !== accountId));
		if (api !== undefined) next[accountId] = api;
		this.#apis = next;
	}

	async #save(account: Account): Promise<void> {
		await accountStore.saveAccount(account);
		this.accounts = byLastUse([...this.accounts.filter((item) => item.id !== account.id), account]);
	}

	async #setMeta(activeId: string | null, pendingPicks: string[]): Promise<void> {
		this.activeId = activeId;
		this.pendingPicks = pendingPicks;
		await writeMeta({ activeAccountId: activeId, careerPickPending: pendingPicks });
	}

	#broadcast(): void {
		this.#channel?.postMessage('changed');
	}
}

function byLastUse(accounts: readonly Account[]): Account[] {
	return [...accounts].sort((a, b) => b.lastUsedAt - a.lastUsedAt);
}

export const session = new Session();
