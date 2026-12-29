import { describe, expect, it } from 'vitest';
import { DataFailure } from '#lib/data/errors.ts';
import { StorageNotAnswering } from '#lib/data/idb.ts';
import { m } from '#lib/paraglide/messages.js';
import { mensaErrorText } from './errorText.ts';

describe('what the canteen page says of a failure', () => {
	it('a storage that gave no answer, as the app says it everywhere, not in English', () => {
		expect(mensaErrorText(new StorageNotAnswering(), m.mensa_sign_in_failed())).toBe(
			m.common_error_storage_not_answering()
		);
	});

	it('a sign-in the service refused or that wants a code: the sign-in failed, not the code’s words', () => {
		for (const words of [
			'This canteen account requires a verification code.',
			'The canteen service did not accept these credentials.'
		]) {
			expect(mensaErrorText(new Error(words), m.mensa_sign_in_failed())).toBe(
				m.mensa_sign_in_failed()
			);
		}
	});

	it('a refusal at the sign-in is the sign-in failing, elsewhere the link that ended', () => {
		const ended = new DataFailure({ kind: 'auth', service: 'compass', reason: 'reauth_required' });
		expect(mensaErrorText(ended, m.mensa_sign_in_failed(), { signIn: true })).toBe(
			m.mensa_sign_in_failed()
		);
		expect(mensaErrorText(ended)).toBe(m.mensa_link_ended());
	});
});
