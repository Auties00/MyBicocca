import {
	CoffeecAppBearerAuth,
	CoffeecAppError,
	type CoffeecAppApi,
	type CoffeecAppUserInfo
} from '@mybicocca/data-api/coffeecapp';
import { accountStore, type Secrets } from '#lib/data/accountStore.ts';
import { accountKey } from '#lib/data/keys.ts';
import { DataFailure, type DataError } from '#lib/data/errors.ts';
import { singleFlight } from '#lib/data/locks.ts';
import { invalidate, setQueryData } from '#lib/data/query.svelte.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { normalizeTagUid } from './model.ts';
import { forgetPayments } from './payments.ts';
import type { E164 } from './phone.ts';

/** The CoffeecApp OAuth tokens and user id an account keeps. */
export type CoffeecAppTokens = NonNullable<Secrets['coffeecApp']>;

/** What the page shows of a signed-in CoffeecApp account. */
export interface CoffeecAppAccount {
	/** The CoffeecApp account's own id. */
	uid: string;
	info: CoffeecAppUserInfo;
	/** The linked tag's UID as hex, whichever form the server stored it in; null when none. */
	tagUid: string | null;
}

const VERIFIER_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** The 15-character PKCE verifier the BitX sign-in expects; with the plain method it is also the challenge. */
function pkceVerifier(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(15));
	return Array.from(bytes, (byte) => VERIFIER_ALPHABET[byte % VERIFIER_ALPHABET.length]).join('');
}

/** CoffeecApp refused the phone number or the password. */
export class SignInRefusedError extends Error {
	override readonly name = 'SignInRefusedError';
}

const SIGN_IN_FIELDS = ['username', 'phone', 'password'];

/**
 * Whether a sign-in's error surely says so. A 401 does, but for the app's own id. A 400 is any request
 * it didn't like: only OAuth's code for it, or the name of one of the two fields, as BitX gives elsewhere.
 */
function refusesSignIn(error: unknown): boolean {
	if (!(error instanceof CoffeecAppError)) return false;
	if (error.status === 401) return error.code !== 'invalid_client';
	if (error.status !== 400) return false;
	const field = error.serverMessage?.trim().toLowerCase() ?? '';
	return error.code === 'invalid_grant' || SIGN_IN_FIELDS.includes(field);
}

async function exchange(
	api: CoffeecAppApi,
	verifier: string,
	code: string | null
): Promise<CoffeecAppTokens> {
	if (!code) throw new DataFailure({ kind: 'decode', detail: 'CoffeecApp sent no code' });
	const token = await api.oauth.exchangeCode(verifier, code).catch((error: unknown) => {
		if (!(error instanceof CoffeecAppError) || error.status >= 500 || error.status === 429) {
			throw error;
		}
		// The password was accepted: this refusal is not about it.
		const detail = `CoffeecApp gave no session: ${error.status}`;
		throw new DataFailure({ kind: 'decode', detail }, { cause: error });
	});
	if (!token.accessToken || !token.uid) {
		throw new DataFailure({ kind: 'decode', detail: 'CoffeecApp sent no session' });
	}
	return { uid: token.uid, accessToken: token.accessToken, refreshToken: token.refreshToken };
}

/**
 * Signs in and returns the session's tokens without storing them: onboarding keeps them until the
 * account they belong to is saved.
 */
export async function requestCoffeecAppTokens(
	api: CoffeecAppApi,
	phone: E164,
	password: string
): Promise<CoffeecAppTokens> {
	const verifier = pkceVerifier();
	const { code } = await api.oauth.signIn(phone, password, verifier).catch((error: unknown) => {
		throw refusesSignIn(error)
			? new SignInRefusedError('CoffeecApp refused the sign-in.', { cause: error })
			: error;
	});
	return exchange(api, verifier, code);
}

export async function signInCoffeecApp(
	scope: SessionScope,
	phone: E164,
	password: string
): Promise<void> {
	const tokens = await requestCoffeecAppTokens(scope.api.coffeecApp, phone, password);
	const before = await currentTokens(scope);
	await storeTokens(scope, tokens);
	// Another CoffeecApp account's balance, cards and payments aren't this one's.
	if (before && before.uid !== tokens.uid) {
		setQueryData<CoffeecAppAccount | null>(
			accountKey(scope.account, 'coffeecapp', 'account'),
			() => null
		);
		await forgetPayments(scope);
	}
	linkChanged(scope);
}

export async function signOutCoffeecApp(scope: SessionScope): Promise<void> {
	const tokens = await currentTokens(scope);
	if (tokens && !tokens.ended) {
		// Revoking is a courtesy to the server; the local sign-out happens either way.
		await scope.api.coffeecApp.oauth
			.revokeToken(tokens.uid, new CoffeecAppBearerAuth(tokens.accessToken))
			.catch(() => undefined);
	}
	await forgetSession(scope);
}

/** Forgets the account's CoffeecApp session here, as after deleting the CoffeecApp account. */
export async function forgetSession(scope: SessionScope): Promise<void> {
	await storeTokens(scope, undefined);
	await forgetPayments(scope);
	linkChanged(scope);
}

export async function coffeecAppAccount(scope: SessionScope): Promise<CoffeecAppAccount | null> {
	if (!(await currentTokens(scope))) return null;
	return withCoffeecAppAuth(scope, async (uid, auth) => {
		const [info, tags] = await Promise.all([
			scope.api.coffeecApp.users.getUserInfo(uid, auth),
			// The tag is a detail of the page: without it, the balance still shows (as on Android).
			scope.api.coffeecApp.tags.getTags(uid, auth).catch((error: unknown) => {
				if (isUnauthorized(error)) throw error;
				return [];
			})
		]);
		const tagUid = tags.map((tag) => normalizeTagUid(tag.uid ?? '')).find(Boolean) ?? null;
		return { uid, info, tagUid };
	});
}

export function invalidateAccount(scope: SessionScope): void {
	invalidate(accountKey(scope.account, 'coffeecapp'));
}

const CHANNEL = 'mybicocca-coffeecapp';

/** The account was linked or unlinked, or its link ended: here and in the app's other tabs. */
function linkChanged(scope: SessionScope): void {
	invalidateAccount(scope);
	if (typeof BroadcastChannel === 'undefined') return;
	const channel = new BroadcastChannel(CHANNEL);
	channel.postMessage(scope.account.id);
	channel.close();
}

/** Reads the account again when another tab changed its link; returns the function that stops it. */
export function followLink(scope: SessionScope): () => void {
	if (typeof BroadcastChannel === 'undefined') return () => undefined;
	const channel = new BroadcastChannel(CHANNEL);
	channel.onmessage = ({ data }) => {
		if (data === scope.account.id) invalidateAccount(scope);
	};
	return () => channel.close();
}

/** Whether a load or an action failed because CoffeecApp ended the link: only a sign-in restores it. */
export function isLinkEnded(error: DataError | undefined): boolean {
	return error?.kind === 'auth' && error.service === 'coffeecApp';
}

const linkEnded = () =>
	new DataFailure({ kind: 'auth', service: 'coffeecApp', reason: 'reauth_required' });

/** CoffeecApp refused, and not in a way that says the link is over: nothing kept is given up for it. */
const linkUnclear = (error?: CoffeecAppError) =>
	new DataFailure(
		{ kind: 'unavailable', service: 'coffeecApp', status: error?.status ?? 0 },
		{ cause: error }
	);

/**
 * Runs `call` with the stored access token, and once more with a renewed one when the server refused
 * it as expired: a request that got no answer, or another one, is never sent again (it may be a payment).
 * Only a renewal CoffeecApp itself refuses ends the link, which keeps its tokens and what is shown.
 * With `from`, nothing is sent once another CoffeecApp account than that one is linked.
 */
export async function withCoffeecAppAuth<T>(
	scope: SessionScope,
	call: (uid: string, auth: CoffeecAppBearerAuth) => Promise<T>,
	from?: string
): Promise<T> {
	const tokens = await usableTokens(scope);
	if (from !== undefined && from !== tokens.uid) throw new NotLinkedError();
	try {
		return await call(tokens.uid, new CoffeecAppBearerAuth(tokens.accessToken));
	} catch (error) {
		if (!isUnauthorized(error)) throw error;
	}
	const renewed = await renew(scope, tokens);
	// Another CoffeecApp account was linked meanwhile: what was asked was asked of the old one.
	if (renewed.uid !== tokens.uid) throw new NotLinkedError();
	try {
		return await call(renewed.uid, new CoffeecAppBearerAuth(renewed.accessToken));
	} catch (error) {
		throw isUnauthorized(error) ? linkUnclear(error as CoffeecAppError) : error;
	}
}

class NotLinkedError extends Error {
	override readonly name = 'NotLinkedError';
	constructor() {
		super('Sign in to CoffeecApp to continue.');
	}
}

export function isUnauthorized(error: unknown): boolean {
	return (
		error instanceof CoffeecAppError &&
		(error.status === 401 || error.code === CoffeecAppError.Unauthorized)
	);
}

/**
 * Tokens that replace `stale`, renewed once for all calls and tabs that need them: CoffeecApp may
 * rotate the refresh token, and a second renewal with the spent one would look like an ended link.
 */
function renew(scope: SessionScope, stale: CoffeecAppTokens): Promise<CoffeecAppTokens> {
	return singleFlight(`auth:${scope.account.id}:coffeecapp`, async () => {
		const kept = await usableTokens(scope);
		// Another tab renewed them, or the student linked the account again.
		if (kept.accessToken !== stale.accessToken) return kept;
		const next = await requestRenewal(scope, kept);
		await accountStore.updateSecrets(scope.account.id, (secrets) =>
			// Signed out or linked again meanwhile: that stands.
			secrets.coffeecApp?.accessToken === kept.accessToken
				? { ...secrets, coffeecApp: next }
				: secrets
		);
		if (next.ended) linkChanged(scope);
		return usableTokens(scope);
	});
}

/** The renewed tokens, or `kept` marked as ended where CoffeecApp refuses to renew them. */
async function requestRenewal(
	scope: SessionScope,
	kept: CoffeecAppTokens
): Promise<CoffeecAppTokens> {
	const ended: CoffeecAppTokens = { ...kept, ended: true };
	if (!kept.refreshToken) return ended;
	let token;
	try {
		token = await scope.api.coffeecApp.oauth.refreshToken(kept.refreshToken);
	} catch (error) {
		if (!(error instanceof CoffeecAppError)) throw error;
		if (refusesRenewal(error)) return ended;
		throw linkUnclear(error);
	}
	if (!token.accessToken) throw linkUnclear();
	return {
		uid: token.uid ?? kept.uid,
		accessToken: token.accessToken,
		refreshToken: token.refreshToken ?? kept.refreshToken
	};
}

/** CoffeecApp's own refusal, with its code: a proxy's or a maintenance page's 400 or 401 has none. */
function refusesRenewal(error: CoffeecAppError): boolean {
	return (error.status === 400 || error.status === 401) && error.code !== undefined;
}

async function usableTokens(scope: SessionScope): Promise<CoffeecAppTokens> {
	const tokens = await currentTokens(scope);
	if (!tokens) throw new NotLinkedError();
	if (tokens.ended) throw linkEnded();
	return tokens;
}

async function currentTokens(scope: SessionScope): Promise<CoffeecAppTokens | undefined> {
	return (await accountStore.secrets(scope.account.id))?.coffeecApp;
}

async function storeTokens(
	scope: SessionScope,
	tokens: CoffeecAppTokens | undefined
): Promise<void> {
	await accountStore.updateSecrets(scope.account.id, (secrets) => {
		const next = { ...secrets };
		if (tokens) next.coffeecApp = tokens;
		else delete next.coffeecApp;
		return next;
	});
}
