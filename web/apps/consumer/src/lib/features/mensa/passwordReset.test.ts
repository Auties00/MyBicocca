import { describe, expect, it } from 'vitest';
import {
	CompassPasswordResetUnavailableError,
	consumePendingPasswordReset,
	parsePasswordResetReply,
	recordPendingPasswordReset
} from './passwordReset.ts';

describe('parsePasswordResetReply', () => {
	it('parses a JSON success reply', () => {
		expect(
			parsePasswordResetReply(
				200,
				JSON.stringify({ status: 'success', messaggio: 'Email inviata' })
			)
		).toEqual({ kind: 'sent', message: 'Email inviata' });
	});

	it('classifies invalid email, unknown account, captcha, and disabled errors', () => {
		expect(
			parsePasswordResetReply(
				200,
				JSON.stringify({ status: 'error', messaggio: 'Email non valida' })
			)
		).toEqual({ kind: 'invalid_email', message: 'Email non valida' });

		expect(
			parsePasswordResetReply(
				200,
				JSON.stringify({ status: 'error', messaggio: 'Utente non trovato' })
			)
		).toEqual({ kind: 'unknown_account', message: 'Utente non trovato' });

		expect(
			parsePasswordResetReply(
				200,
				JSON.stringify({ status: 'error', messaggio: 'Captcha non valido' })
			)
		).toEqual({ kind: 'captcha_invalid', message: 'Captcha non valido' });

		expect(
			parsePasswordResetReply(
				200,
				JSON.stringify({ status: 'error', messaggio: 'Funzione non abilitata' })
			)
		).toEqual({ kind: 'disabled', message: 'Funzione non abilitata' });
	});

	it('extracts HTML notice alerts when Compass replies with HTML', () => {
		const html = '<div class="bs-callout avvisi">Nessun account trovato per questa email.</div>';
		expect(parsePasswordResetReply(200, html)).toEqual({
			kind: 'unknown_account',
			message: 'Nessun account trovato per questa email.'
		});
	});

	it('throws CompassPasswordResetUnavailableError on unexpected replies', () => {
		expect(() => parsePasswordResetReply(500, '<html><body>Oops</body></html>')).toThrow(
			CompassPasswordResetUnavailableError
		);
	});
});

describe('pending password reset tracking', () => {
	it('consumes a recorded reset address once, case-insensitively', () => {
		recordPendingPasswordReset('m.rossi@campus.unimib.it');
		expect(consumePendingPasswordReset('other@campus.unimib.it')).toBe(false);
		expect(consumePendingPasswordReset('M.ROSSI@campus.unimib.it')).toBe(true);
		expect(consumePendingPasswordReset('m.rossi@campus.unimib.it')).toBe(false);
	});
});
