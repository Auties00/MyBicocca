import { CoffeecAppError, type CoffeecAppApi } from '@mybicocca/data-api/coffeecapp';
import { ApiFailure } from '@mybicocca/data-api/runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NetworkError } from '#lib/api/errors.ts';
import { formatTime } from '#lib/format/dates.ts';
import { m } from '#lib/paraglide/messages.js';
import { signInErrorText } from './errors.ts';
import type { E164 } from './phone.ts';
import { requestCoffeecAppTokens } from './session.ts';

const answered = (status: number, code?: string, message?: string) =>
	new CoffeecAppError(new ApiFailure(status, code, message ?? code ?? `HTTP ${status}`, message));

describe('why a sign-in to CoffeecApp failed', () => {
	beforeEach(() => vi.useFakeTimers({ now: new Date(2026, 9, 5, 9, 30, 20) }));
	afterEach(() => vi.useRealTimers());

	const session = { uid: 'u1', accessToken: 'made up', refreshToken: null };

	const said = async (oauth: { signIn?: unknown; exchangeCode?: unknown }) => {
		const answer = (value: unknown) => async () => {
			if (value instanceof Error) throw value;
			return value;
		};
		const api = {
			oauth: {
				signIn: answer(oauth.signIn ?? { code: 'c' }),
				exchangeCode: answer(oauth.exchangeCode ?? session)
			}
		} as unknown as CoffeecAppApi;
		return requestCoffeecAppTokens(api, '+393330000000' as E164, 'made up').then(
			() => undefined,
			signInErrorText
		);
	};

	it.each([
		['401', answered(401)],
		['401 Unauthorized', answered(401, 'Unauthorized')],
		['400 with OAuth’s code for it', answered(400, 'invalid_grant')],
		['400 about the number', answered(400, 'InvalidParams', 'username')],
		['400 about the phone', answered(400, 'InvalidParams', 'phone')],
		['400 about the password', answered(400, 'InvalidParams', 'password')]
	])('%s: the number or the password is wrong', async (_, signIn) => {
		expect(await said({ signIn })).toBe(m.coffeecapp_sign_in_failed());
	});

	it.each([
		['400', answered(400)],
		['400 that names no field', answered(400, 'InvalidParams')],
		['400 about something else', answered(400, 'InvalidParams', 'code_challenge')],
		['403', answered(403)],
		['403 with a reason', answered(403, 'Forbidden', 'blocked')]
	])('%s, which may be a wrong password: only that it failed', async (_, signIn) => {
		expect(await said({ signIn })).toBe(m.auth_error_unknown());
	});

	it.each([
		['401 about the app', answered(401, 'invalid_client')],
		['404', answered(404)],
		['no code', { code: null }]
	])('%s: an answer nobody expects, not a wrong password', async (_, signIn) => {
		expect(await said({ signIn })).toBe(m.common_error_site_changed());
	});

	it.each([
		['400', answered(400, 'invalid_grant')],
		['401', answered(401)],
		['403', answered(403)],
		['no session', { ...session, accessToken: null }]
	])('%s once the password was accepted: not a wrong one', async (_, exchangeCode) => {
		expect(await said({ exchangeCode })).toBe(m.common_error_site_changed());
	});

	it('too many tries: when to try again, a minute from now and no less', async () => {
		expect(await said({ signIn: answered(429) })).toBe(
			m.settings_pin_wait({ time: formatTime(new Date(2026, 9, 5, 9, 32)) })
		);
	});

	it('down or not reached: as everywhere', async () => {
		expect(await said({ signIn: answered(503) })).toBe(m.common_error_unavailable());
		expect(await said({ signIn: new NetworkError('made up', { offline: true }) })).toBe(
			m.common_error_offline()
		);
	});
});
