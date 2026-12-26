import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CoffeecAppError, type CoffeecAppBearerAuth } from '@mybicocca/data-api/coffeecapp';
import { ApiFailure } from '@mybicocca/data-api/runtime';
import { NetworkError } from '#lib/api/errors.ts';
import { accountStore, type Secrets } from '#lib/data/accountStore.ts';
import { toDataError } from '#lib/data/errors.ts';
import { setQueryData } from '#lib/data/query.svelte.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import type { E164 } from './phone.ts';
import {
	coffeecAppAccount,
	followLink,
	forgetSession,
	isLinkEnded,
	signInCoffeecApp,
	withCoffeecAppAuth,
	type CoffeecAppTokens
} from './session.ts';

vi.mock('#lib/data/query.svelte.ts', () => ({ invalidate: vi.fn(), setQueryData: vi.fn() }));

const failure = (status: number, code?: string) =>
	new CoffeecAppError(new ApiFailure(status, code, code ?? `HTTP ${status}`));

const stale: CoffeecAppTokens = { uid: 'u1', accessToken: 'old', refreshToken: 'refresh-1' };
const fresh = { uid: 'u1', accessToken: 'new', refreshToken: 'refresh-2' };

const signedIn = { password: 'p', wsToken: 'made-up', privateToken: 'made-up' };
let secrets: Secrets;
let refreshToken: ReturnType<typeof vi.fn>;
let scope: SessionScope;

beforeEach(() => {
	secrets = { ...signedIn, coffeecApp: stale };
	vi.spyOn(accountStore, 'secrets').mockImplementation(async () => ({ ...secrets }));
	vi.spyOn(accountStore, 'updateSecrets').mockImplementation(async (_id, update) => {
		secrets = update(secrets);
	});
	refreshToken = vi.fn(async () => fresh);
	vi.mocked(setQueryData).mockClear();
	scope = {
		account: { id: 'acct-1' },
		api: { coffeecApp: { oauth: { refreshToken } } }
	} as unknown as SessionScope;
});

/** A call the server refuses with 401 until it is made with `accepted`. */
function callAccepting(accepted: string) {
	return vi.fn(async (_uid: string, auth: CoffeecAppBearerAuth) => {
		if (auth.token !== accepted) throw failure(401, CoffeecAppError.Unauthorized);
		return auth.token;
	});
}

describe('withCoffeecAppAuth', () => {
	it('refreshes once for calls that expire together, and retries each with the new token', async () => {
		const call = callAccepting('new');
		const results = await Promise.all([
			withCoffeecAppAuth(scope, call),
			withCoffeecAppAuth(scope, call),
			withCoffeecAppAuth(scope, call)
		]);
		expect(results).toEqual(['new', 'new', 'new']);
		expect(refreshToken).toHaveBeenCalledTimes(1);
		expect(refreshToken).toHaveBeenCalledWith('refresh-1');
		expect(secrets.coffeecApp).toEqual(fresh);
	});

	it('uses tokens stored meanwhile instead of spending the refresh token again', async () => {
		const call = vi.fn(async (_uid: string, auth: CoffeecAppBearerAuth) => {
			if (auth.token === 'old') {
				secrets = { ...signedIn, coffeecApp: fresh };
				throw failure(401);
			}
			return auth.token;
		});
		await expect(withCoffeecAppAuth(scope, call)).resolves.toBe('new');
		expect(refreshToken).not.toHaveBeenCalled();
	});

	const ended = (error: unknown) => isLinkEnded(toDataError(error));
	const failsWith = async (call: () => Promise<unknown>) =>
		call().then(
			() => expect.unreachable('it worked'),
			(error: unknown) => error
		);

	it.each([400, 401])('ends the link when CoffeecApp refuses to renew it (%i)', async (status) => {
		refreshToken.mockRejectedValue(failure(status, 'invalid_grant'));
		expect(ended(await failsWith(() => withCoffeecAppAuth(scope, callAccepting('new'))))).toBe(
			true
		);
		expect(secrets.coffeecApp).toEqual({ ...stale, ended: true });
	});

	it('ends the link that has nothing to renew it with', async () => {
		secrets = { ...signedIn, coffeecApp: { ...stale, refreshToken: null } };
		expect(ended(await failsWith(() => withCoffeecAppAuth(scope, callAccepting('new'))))).toBe(
			true
		);
		expect(refreshToken).not.toHaveBeenCalled();
	});

	it('asks nothing more of an ended link', async () => {
		secrets = { ...signedIn, coffeecApp: { ...stale, ended: true } };
		const call = vi.fn();
		expect(ended(await failsWith(() => withCoffeecAppAuth(scope, call)))).toBe(true);
		expect(ended(await failsWith(() => coffeecAppAccount(scope)))).toBe(true);
		expect(call).not.toHaveBeenCalled();
		expect(refreshToken).not.toHaveBeenCalled();
	});

	it.each([
		['a 400 page without a code', () => Promise.reject(failure(400))],
		['a 401 page without a code', () => Promise.reject(failure(401))],
		['a 403', () => Promise.reject(failure(403, 'Forbidden'))],
		['a 503', () => Promise.reject(failure(503))],
		['an answer without a token', () => Promise.resolve({ ...fresh, accessToken: null })],
		['no answer', () => Promise.reject(new DOMException('', 'TimeoutError'))],
		['no network', () => Promise.reject(new NetworkError('gone', { offline: true }))]
	])('keeps the link after %s on the renewal, and sends nothing again', async (_name, answer) => {
		refreshToken.mockImplementation(answer);
		const call = callAccepting('new');
		const error = await failsWith(() => withCoffeecAppAuth(scope, call));
		expect(ended(error)).toBe(false);
		expect(secrets.coffeecApp).toEqual(stale);
		expect(call).toHaveBeenCalledTimes(1);
	});

	it('takes a renewed token that is refused for an outage, not for the end', async () => {
		const call = callAccepting('none');
		const error = await failsWith(() => withCoffeecAppAuth(scope, call));
		expect(toDataError(error)).toMatchObject({ kind: 'unavailable', service: 'coffeecApp' });
		expect(secrets.coffeecApp).toEqual(fresh);
		expect(call).toHaveBeenCalledTimes(2);
	});

	it.each([
		['a timeout', new DOMException('', 'TimeoutError')],
		['a 500', failure(500)]
	])('sends a payment only once when it meets %s after the renewal', async (_name, error) => {
		const pay = vi.fn(async (_uid: string, auth: CoffeecAppBearerAuth) => {
			throw auth.token === 'old' ? failure(401) : error;
		});
		await expect(withCoffeecAppAuth(scope, pay)).rejects.toBe(error);
		expect(pay).toHaveBeenCalledTimes(2);
	});

	it('leaves an account signed out while it was renewed', async () => {
		refreshToken.mockImplementation(async () => {
			await forgetSession(scope);
			return fresh;
		});
		const call = callAccepting('new');
		await failsWith(() => withCoffeecAppAuth(scope, call));
		expect(secrets.coffeecApp).toBeUndefined();
		expect(call).toHaveBeenCalledTimes(1);
	});

	it('does not end a link made anew while the old one was refused', async () => {
		const anew = { uid: 'u1', accessToken: 'new', refreshToken: 'refresh-9' };
		refreshToken.mockImplementation(async () => {
			secrets = { ...signedIn, coffeecApp: anew };
			throw failure(400, 'invalid_grant');
		});
		await expect(withCoffeecAppAuth(scope, callAccepting('new'))).resolves.toBe('new');
		expect(secrets.coffeecApp).toEqual(anew);
	});

	it('never repeats for another CoffeecApp account what was asked of the first', async () => {
		const call = vi.fn(async () => {
			secrets = { ...signedIn, coffeecApp: { ...fresh, uid: 'u2' } };
			throw failure(401);
		});
		await failsWith(() => withCoffeecAppAuth(scope, call));
		expect(call).toHaveBeenCalledTimes(1);
	});

	it('passes other failures on without refreshing', async () => {
		const call = vi.fn(async () => {
			throw failure(500);
		});
		await expect(withCoffeecAppAuth(scope, call)).rejects.toMatchObject({ status: 500 });
		expect(refreshToken).not.toHaveBeenCalled();
		expect(secrets.coffeecApp).toEqual(stale);
	});
});

describe('linking the account again', () => {
	const oauth = (uid: string | null) => ({
		signIn: vi.fn(async () => ({ code: uid && 'code' })),
		exchangeCode: vi.fn(async () => ({ ...fresh, uid }))
	});
	const linkAgain = (uid: string | null) => {
		scope = { ...scope, api: { coffeecApp: { oauth: oauth(uid) } } } as unknown as SessionScope;
		return signInCoffeecApp(scope, '+393330000000' as E164, 'made up');
	};

	it('replaces the ended link, and keeps what is shown until the account is read', async () => {
		secrets = { ...signedIn, coffeecApp: { ...stale, ended: true } };
		await linkAgain('u1');
		expect(secrets.coffeecApp).toEqual(fresh);
		expect(setQueryData).not.toHaveBeenCalled();
	});

	it('keeps everything when the new sign-in is refused', async () => {
		secrets = { ...signedIn, coffeecApp: { ...stale, ended: true } };
		await expect(linkAgain(null)).rejects.toThrow();
		expect(secrets.coffeecApp).toEqual({ ...stale, ended: true });
	});

	it("does not show another CoffeecApp account's balance as this one's", async () => {
		await linkAgain('u2');
		expect(setQueryData).toHaveBeenCalledOnce();
	});

	it('is heard in the other tabs, for the same account only', async () => {
		const { invalidate } = await import('#lib/data/query.svelte.ts');
		vi.mocked(invalidate).mockClear();
		const other = { ...scope, account: { id: 'acct-2' } } as unknown as SessionScope;
		const stops = [followLink(scope), followLink(other)];
		await linkAgain('u1');
		await vi.waitFor(() => expect(invalidate).toHaveBeenCalledTimes(2));
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(invalidate).toHaveBeenCalledTimes(2);
		for (const stop of stops) stop();
	});
});
