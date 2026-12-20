import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CoffeecAppError, type CoffeecAppBearerAuth } from '@mybicocca/data-api/coffeecapp';
import { ApiFailure } from '@mybicocca/data-api/runtime';
import { accountStore, type Secrets } from '#lib/data/accountStore.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { withCoffeecAppAuth, type CoffeecAppTokens } from './session.ts';

vi.mock('#lib/data/query.svelte.ts', () => ({ invalidate: vi.fn() }));

const failure = (status: number, code?: string) =>
	new CoffeecAppError(new ApiFailure(status, code, code ?? `HTTP ${status}`));

const stale: CoffeecAppTokens = { uid: 'u1', accessToken: 'old', refreshToken: 'refresh-1' };
const fresh = { uid: 'u1', accessToken: 'new', refreshToken: 'refresh-2' };

let secrets: Secrets;
let refreshToken: ReturnType<typeof vi.fn>;
let scope: SessionScope;

beforeEach(() => {
	secrets = { coffeecApp: stale };
	vi.spyOn(accountStore, 'secrets').mockImplementation(async () => ({ ...secrets }));
	vi.spyOn(accountStore, 'updateSecrets').mockImplementation(async (_id, update) => {
		secrets = update(secrets);
		return secrets;
	});
	refreshToken = vi.fn(async () => fresh);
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
				secrets = { coffeecApp: fresh };
				throw failure(401);
			}
			return auth.token;
		});
		await expect(withCoffeecAppAuth(scope, call)).resolves.toBe('new');
		expect(refreshToken).not.toHaveBeenCalled();
	});

	it('signs out when the server refuses the refresh', async () => {
		refreshToken.mockRejectedValue(failure(400));
		await expect(withCoffeecAppAuth(scope, callAccepting('new'))).rejects.toMatchObject({
			status: 401
		});
		expect(secrets.coffeecApp).toBeUndefined();
	});

	it('keeps the session when the refresh fails on the way', async () => {
		refreshToken.mockRejectedValue(failure(503));
		await expect(withCoffeecAppAuth(scope, callAccepting('new'))).rejects.toMatchObject({
			status: 503
		});
		expect(secrets.coffeecApp).toEqual(stale);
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
