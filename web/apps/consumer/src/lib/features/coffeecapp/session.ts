import {
	CoffeecAppBearerAuth,
	CoffeecAppError,
	type CoffeecAppApi,
	type CoffeecAppUserInfo
} from '@mybicocca/data-api/coffeecapp';
import { accountStore, type Secrets } from '#lib/data/accountStore.ts';
import { accountKey } from '#lib/data/keys.ts';
import { invalidate } from '#lib/data/query.svelte.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { normalizeTagUid } from './model.ts';
import type { E164 } from './phone.ts';

/** The CoffeecApp OAuth tokens and user id an account keeps. */
export type CoffeecAppTokens = NonNullable<Secrets['coffeecApp']>;

/** What the page shows of a signed-in CoffeecApp account. */
export interface CoffeecAppAccount {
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

async function exchange(
	api: CoffeecAppApi,
	verifier: string,
	code: string | null
): Promise<CoffeecAppTokens> {
	if (!code) throw new Error('CoffeecApp did not accept these credentials.');
	const token = await api.oauth.exchangeCode(verifier, code);
	if (!token.accessToken || !token.uid) throw new Error('CoffeecApp did not return a session.');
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
	const { code } = await api.oauth.signIn(phone, password, verifier);
	return exchange(api, verifier, code);
}

export async function signInCoffeecApp(
	scope: SessionScope,
	phone: E164,
	password: string
): Promise<void> {
	await storeTokens(scope, await requestCoffeecAppTokens(scope.api.coffeecApp, phone, password));
	invalidateAccount(scope);
}

export async function signOutCoffeecApp(scope: SessionScope): Promise<void> {
	const tokens = await currentTokens(scope);
	if (tokens) {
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
	invalidateAccount(scope);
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
		return { info, tagUid };
	});
}

export function invalidateAccount(scope: SessionScope): void {
	invalidate(accountKey(scope.account, 'coffeecapp'));
}

/**
 * Runs `call` with the stored access token, refreshing it once when the server says it expired.
 * Only a refresh the server refuses signs out; one that fails on the way (offline, a 5xx) leaves
 * the session for the next try, as Android does.
 */
export async function withCoffeecAppAuth<T>(
	scope: SessionScope,
	call: (uid: string, auth: CoffeecAppBearerAuth) => Promise<T>
): Promise<T> {
	const tokens = await currentTokens(scope);
	if (!tokens) throw new Error('Sign in to CoffeecApp to continue.');
	try {
		return await call(tokens.uid, new CoffeecAppBearerAuth(tokens.accessToken));
	} catch (error) {
		if (!isUnauthorized(error)) throw error;
		const refreshed = await refreshOnce(scope, tokens);
		if (!refreshed) {
			// The account may have signed out or in again meanwhile: only these tokens go.
			if ((await currentTokens(scope))?.accessToken === tokens.accessToken) {
				await forgetSession(scope);
			}
			throw error;
		}
		return call(refreshed.uid, new CoffeecAppBearerAuth(refreshed.accessToken));
	}
}

export function isUnauthorized(error: unknown): boolean {
	return (
		error instanceof CoffeecAppError &&
		(error.status === 401 || error.code === CoffeecAppError.Unauthorized)
	);
}

/** One refresh per account at a time: BitX may rotate the refresh token, spending the old one. */
const refreshing = new Map<string, Promise<CoffeecAppTokens | null>>();

function refreshOnce(
	scope: SessionScope,
	stale: CoffeecAppTokens
): Promise<CoffeecAppTokens | null> {
	const id = scope.account.id;
	let pending = refreshing.get(id);
	if (!pending) {
		pending = refresh(scope, stale).finally(() => refreshing.delete(id));
		refreshing.set(id, pending);
	}
	return pending;
}

async function refresh(
	scope: SessionScope,
	stale: CoffeecAppTokens
): Promise<CoffeecAppTokens | null> {
	// Another call may have refreshed already: its tokens are the ones to use.
	const stored = await currentTokens(scope);
	if (!stored) return null;
	if (stored.accessToken !== stale.accessToken) return stored;
	if (!stored.refreshToken) return null;
	let token;
	try {
		token = await scope.api.coffeecApp.oauth.refreshToken(stored.refreshToken);
	} catch (error) {
		if (error instanceof CoffeecAppError && (error.status === 400 || error.status === 401)) {
			return null;
		}
		throw error;
	}
	if (!token.accessToken) return null;
	const next = {
		uid: token.uid ?? stored.uid,
		accessToken: token.accessToken,
		refreshToken: token.refreshToken ?? stored.refreshToken
	};
	await storeTokens(scope, next);
	return next;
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
