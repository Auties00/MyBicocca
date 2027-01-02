import { RelayHeader } from '@mybicocca/relay/protocol';
import { describe, expect, it } from 'vitest';
import { NetworkError, RelayError } from '../errors.ts';
import {
	AUTOLOGIN_COOLDOWN_MS,
	MoodleSessionRenewalError,
	moodleAutologin
} from './moodleAutologin.ts';

const request = { wstoken: 'a'.repeat(32), privatetoken: 'priv123', userid: 42 };

function relayErrorResponse(
	status: number,
	code: string,
	message: string,
	moodleCode?: string
): Response {
	return Response.json(
		{ error: code, message, ...(moodleCode === undefined ? {} : { moodleCode }) },
		{ status, headers: { [RelayHeader.error]: code } }
	);
}

describe('moodleAutologin', () => {
	it('returns the minted MoodleSession cookie on success', async () => {
		const session = await moodleAutologin(request, async () =>
			Response.json({ moodleSession: 'fresh_cookie' })
		);
		expect(session).toBe('fresh_cookie');
	});

	it('classifies autologin_too_soon as rate_limited with the six-minute cooldown', async () => {
		await expect(
			moodleAutologin(request, async () =>
				relayErrorResponse(429, 'autologin_too_soon', 'Moodle refused a key this soon')
			)
		).rejects.toMatchObject({
			name: 'MoodleSessionRenewalError',
			kind: 'rate_limited',
			retryAfterMs: AUTOLOGIN_COOLDOWN_MS
		});
	});

	it.each(['invalidtoken', 'invalidprivatetoken', 'accessexception'])(
		'classifies Moodle %s refusal as invalid_token',
		async (moodleCode) => {
			await expect(
				moodleAutologin(request, async () =>
					relayErrorResponse(409, 'autologin_refused', 'Moodle refused the key', moodleCode)
				)
			).rejects.toMatchObject({
				name: 'MoodleSessionRenewalError',
				kind: 'invalid_token',
				moodleCode
			});
		}
	);

	it('classifies non-token refusals (e.g. landed_on_login_page) as failed', async () => {
		await expect(
			moodleAutologin(request, async () =>
				relayErrorResponse(409, 'autologin_refused', 'Did not log in', 'landed_on_login_page')
			)
		).rejects.toMatchObject({
			name: 'MoodleSessionRenewalError',
			kind: 'failed',
			moodleCode: 'landed_on_login_page'
		});
	});

	it('treats an empty moodleSession response as failed', async () => {
		await expect(
			moodleAutologin(request, async () => Response.json({ moodleSession: '   ' }))
		).rejects.toBeInstanceOf(MoodleSessionRenewalError);
	});

	it('propagates transport errors unchanged', async () => {
		await expect(
			moodleAutologin(request, async () => relayErrorResponse(504, 'upstream_timeout', 'Timed out'))
		).rejects.toBeInstanceOf(RelayError);

		await expect(
			moodleAutologin(request, async () => {
				throw new TypeError('Failed to fetch');
			})
		).rejects.toBeInstanceOf(NetworkError);
	});
});
