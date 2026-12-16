import {
	CoffeecAppBearerAuth,
	CoffeecAppError,
	type CoffeecAppApi,
	type CoffeecAppCreditCard,
	type CoffeecAppPaymentSystem,
	type CoffeecAppTag,
	type CoffeecAppUserInfo
} from '@mybicocca/data-api/coffeecapp';
import { accountStore, type Secrets } from '#lib/data/accountStore.ts';
import { accountKey } from '#lib/data/keys.ts';
import { invalidate } from '#lib/data/query.svelte.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';

/** The CoffeecApp OAuth tokens and user id an account keeps. */
export type CoffeecAppTokens = NonNullable<Secrets['coffeecApp']>;
type Tokens = CoffeecAppTokens;

/** What the page shows of a signed-in CoffeecApp account. */
export interface CoffeecAppAccount {
	info: CoffeecAppUserInfo;
	tags: CoffeecAppTag[];
}

const VERIFIER_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** The 15-character PKCE verifier the BitX sign-in expects; with the plain method it is also the challenge. */
function pkceVerifier(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(15));
	return Array.from(bytes, (byte) => VERIFIER_ALPHABET[byte % VERIFIER_ALPHABET.length]).join('');
}

/**
 * Signs in with a phone number in E.164 form and returns the session's tokens without storing
 * them: onboarding keeps them until the account they belong to is saved.
 */
export async function requestCoffeecAppTokens(
	api: CoffeecAppApi,
	phone: string,
	password: string
): Promise<CoffeecAppTokens> {
	const verifier = pkceVerifier();
	const { code } = await api.oauth.signIn(phone, password, verifier);
	if (!code) throw new Error('CoffeecApp did not accept these credentials.');
	const token = await api.oauth.exchangeCode(verifier, code);
	if (!token.accessToken || !token.uid) throw new Error('CoffeecApp did not return a session.');
	return { uid: token.uid, accessToken: token.accessToken, refreshToken: token.refreshToken };
}

export async function signInCoffeecApp(
	scope: SessionScope,
	phone: string,
	password: string
): Promise<void> {
	await storeTokens(scope, await requestCoffeecAppTokens(scope.api.coffeecApp, phone, password));
	invalidate(accountKey(scope.account, 'coffeecapp'));
}

export async function signOutCoffeecApp(scope: SessionScope): Promise<void> {
	const tokens = await currentTokens(scope);
	if (tokens) {
		// Revoking is a courtesy to the server; the local sign-out happens either way.
		await scope.api.coffeecApp.oauth
			.revokeToken(tokens.uid, new CoffeecAppBearerAuth(tokens.accessToken))
			.catch(() => undefined);
	}
	await storeTokens(scope, undefined);
	invalidate(accountKey(scope.account, 'coffeecapp'));
}

export async function coffeecAppAccount(scope: SessionScope): Promise<CoffeecAppAccount | null> {
	if (!(await currentTokens(scope))) return null;
	return withCoffeecAppAuth(scope, async (uid, auth) => {
		const [info, tags] = await Promise.all([
			scope.api.coffeecApp.users.getUserInfo(uid, auth),
			scope.api.coffeecApp.tags.getTags(uid, auth)
		]);
		return { info, tags };
	});
}

export function paymentSystems(
	scope: SessionScope,
	locale: string,
	amountMilliEuros: number
): Promise<CoffeecAppPaymentSystem[]> {
	return withCoffeecAppAuth(scope, (uid, auth) =>
		scope.api.coffeecApp.payments.getPaymentSystems(uid, locale, 'web', auth, {
			amount: amountMilliEuros
		})
	);
}

/**
 * Charges a saved card. Returns the 3-D Secure page to open when the bank asks for one, or null
 * when the top-up went through at once.
 */
export function rechargeWithCard(
	scope: SessionScope,
	card: CoffeecAppCreditCard,
	walletId: string,
	amountMilliEuros: number
): Promise<string | null> {
	return withCoffeecAppAuth(scope, async (uid, auth) => {
		const result = await scope.api.coffeecApp.payments.rechargeWithCard(
			uid,
			{ amount: amountMilliEuros, cardId: card.id ?? '', walletId },
			auth
		);
		return result.url;
	});
}

/** The card provider's form for adding a card, to open in a new tab. */
export function addCardFormUrl(scope: SessionScope): Promise<string | null> {
	return withCoffeecAppAuth(
		scope,
		async (uid, auth) => (await scope.api.coffeecApp.payments.initAddCard(uid, auth)).formUri
	);
}

export function removeCard(scope: SessionScope, cardId: string): Promise<void> {
	return withCoffeecAppAuth(scope, (uid, auth) =>
		scope.api.coffeecApp.payments.removeCard(cardId, uid, auth)
	);
}

export function linkTag(scope: SessionScope, tagUid: string): Promise<CoffeecAppTag> {
	return withCoffeecAppAuth(scope, (uid, auth) =>
		scope.api.coffeecApp.tags.addTag(uid, { uid: tagUid }, auth)
	);
}

export function unlinkTag(scope: SessionScope, tagUid: string): Promise<void> {
	return withCoffeecAppAuth(scope, (uid, auth) =>
		scope.api.coffeecApp.tags.removeTag(tagUid, uid, auth)
	);
}

export function updateName(scope: SessionScope, name: string): Promise<void> {
	return withCoffeecAppAuth(scope, (uid, auth) =>
		scope.api.coffeecApp.users.updateProfile(
			uid,
			{ name: name.trim(), birthDate: null, sex: null, jobId: null },
			auth
		)
	);
}

export function changePassword(
	scope: SessionScope,
	oldPassword: string,
	password: string
): Promise<void> {
	return withCoffeecAppAuth(scope, (uid, auth) =>
		scope.api.coffeecApp.users.changePassword(uid, { oldPassword, password }, auth)
	);
}

/**
 * Runs `call` with the stored access token, refreshing it once when the server says it expired,
 * and signs out when the refresh is refused too.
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
		if (!isExpired(error)) throw error;
		const refreshed = tokens.refreshToken ? await refresh(scope, tokens) : null;
		if (!refreshed) {
			await storeTokens(scope, undefined);
			invalidate(accountKey(scope.account, 'coffeecapp'));
			throw error;
		}
		return call(refreshed.uid, new CoffeecAppBearerAuth(refreshed.accessToken));
	}
}

async function refresh(scope: SessionScope, tokens: Tokens): Promise<Tokens | null> {
	try {
		const token = await scope.api.coffeecApp.oauth.refreshToken(tokens.refreshToken ?? '');
		if (!token.accessToken) return null;
		const next = {
			uid: token.uid ?? tokens.uid,
			accessToken: token.accessToken,
			refreshToken: token.refreshToken ?? tokens.refreshToken
		};
		await storeTokens(scope, next);
		return next;
	} catch {
		return null;
	}
}

function isExpired(error: unknown): boolean {
	return error instanceof CoffeecAppError && error.status === 401;
}

async function currentTokens(scope: SessionScope): Promise<Tokens | undefined> {
	return (await accountStore.secrets(scope.account.id)).coffeecApp;
}

async function storeTokens(scope: SessionScope, tokens: Tokens | undefined): Promise<void> {
	await accountStore.updateSecrets(scope.account.id, (secrets) => {
		const next = { ...secrets };
		if (tokens) next.coffeecApp = tokens;
		else delete next.coffeecApp;
		return next;
	});
}
