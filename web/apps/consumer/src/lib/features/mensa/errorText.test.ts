import { CompassError } from '@mybicocca/data-api/compass';
import { ApiFailure } from '@mybicocca/data-api/runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataFailure, toDataError } from '#lib/data/errors.ts';
import { StorageNotAnswering } from '#lib/data/idb.ts';
import { formatTime } from '#lib/format/dates.ts';
import { m } from '#lib/paraglide/messages.js';
import {
	activationRefusalText,
	emailRefusalText,
	mensaErrorText,
	refusedOrder,
	resetRefusalText,
	signUpRefusalTexts
} from './errorText.ts';
import { parsePasswordResetReply } from './passwordReset.ts';
import { parseActivationReply, parseEmailCheck, parseSubmitReply } from './signUp.ts';

const WORDS = 'Parole della mensa';
const answered = (status: number, words?: string) =>
	new CompassError(new ApiFailure(status, 'error', words ?? `HTTP ${status}`, words));
const aMinuteOn = () => m.settings_pin_wait({ time: formatTime(new Date(2026, 9, 5, 9, 32)) });

beforeEach(() => vi.useFakeTimers({ now: new Date(2026, 9, 5, 9, 30, 20) }));
afterEach(() => vi.useRealTimers());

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

	it.each([400, 403, 409, 422, 429, 500, 503])('never the canteen’s own words: %i', (status) => {
		for (const error of [answered(status, WORDS), toDataError(answered(status, WORDS))]) {
			for (const said of [
				mensaErrorText(error),
				mensaErrorText(error, m.mensa_order_failed()),
				mensaErrorText(error, m.mensa_sign_in_failed(), { signIn: true })
			]) {
				expect(said).not.toContain(WORDS);
			}
		}
	});

	it('a refusal: what failed, else that the service refused; not an order where there is none', () => {
		expect(mensaErrorText(answered(400, WORDS), m.mensa_order_failed())).toBe(
			m.mensa_order_failed()
		);
		expect(mensaErrorText(answered(400, WORDS))).toBe(m.common_error_rejected());
		expect(mensaErrorText(new Error('made up'))).toBe(m.common_error_unexpected());
	});

	it('down, or too many tries: as everywhere', () => {
		expect(mensaErrorText(answered(503, WORDS), m.mensa_order_failed())).toBe(
			m.common_error_unavailable()
		);
		expect(mensaErrorText(answered(429, WORDS), m.mensa_order_failed())).toBe(aMinuteOn());
	});
});

describe('why an order did not go through', () => {
	const reasonOf = (status: number, words?: string) =>
		refusedOrder(answered(status, words), m.mensa_order_failed());

	it('refused with a reason: the canteen’s own, under the app’s sentence, without its rules', () => {
		for (const status of [400, 403, 409, 422]) {
			expect(
				reasonOf(
					status,
					'I seguenti extra non possono essere prenotati: PASTA (Primi Piatti).\r\n\r\nCOMBINAZIONI CONSENTITE ...'
				)
			).toEqual({
				text: m.mensa_order_failed(),
				reason: 'I seguenti extra non possono essere prenotati: PASTA (Primi Piatti).'
			});
		}
		for (const words of [
			'Il turno delle 12:30 è chiuso.',
			'Ordini chiusi',
			"È stato raggiunto il numero massimo di pasti: l'ordine non è possibile",
			'I seguenti extra non possono essere prenotati: THE ALLA PESCA (Bevande).',
			'1 piatto non è più disponibile.',
			'12:30: turno chiuso',
			'- Turno chiuso, scegline un altro',
			'«Lasagne» non è più disponibile',
			'Hot dog e Fish and chips non sono più disponibili.',
			`Non prenotabili: ${Array(10).fill('PASTA AL FORNO (Primi Piatti)').join(', ')}.`
		]) {
			expect(reasonOf(400, words).reason).toBe(words);
		}
	});

	it.each([
		undefined,
		'',
		'Chiuso',
		'E_4012',
		'12 34',
		'ERR_ORDER_CLOSED turno chiuso',
		'<b>Turno chiuso</b> per oggi',
		'Il turno &egrave; chiuso',
		'{"turno": "chiuso adesso"}',
		'SQLSTATE[23000]: Integrity constraint violation',
		'Bad Request',
		'Order not found',
		'Unprocessable Entity',
		'Service Unavailable',
		'Token expired',
		'Payload Too Large',
		'Trying to access array offset on value of type int',
		'No query results for model App',
		'Division by zero',
		'Undefined variable: turno chiuso',
		'App\\Exceptions\\OrderException: turno chiuso',
		`Il turno è chiuso ${'e resta chiuso '.repeat(30)}`
	])('refused with what is no sentence for the student (%s): the app’s own alone', (words) => {
		expect(reasonOf(400, words)).toEqual({ text: m.mensa_order_failed() });
	});

	it('no refusal of this order: no reason, whatever the canteen says', () => {
		const words = 'Il servizio riprende domani.';
		expect(reasonOf(503, words)).toEqual({ text: m.common_error_unavailable() });
		expect(reasonOf(429, words)).toEqual({ text: aMinuteOn() });
		expect(reasonOf(401, words)).toEqual({ text: m.mensa_link_ended() });
		expect(refusedOrder(new Error(words))).toEqual({ text: m.common_error_unexpected() });
	});
});

describe('why a sign-in to the canteen failed', () => {
	const said = (error: unknown) =>
		mensaErrorText(error, m.mensa_sign_in_failed(), { signIn: true });

	it('refused, with a 401 or a reason: check the email and the password', () => {
		for (const error of [answered(401), answered(400, WORDS), answered(403, WORDS)]) {
			expect(said(error)).toBe(m.mensa_sign_in_failed());
		}
	});

	it('refused without a reason, maybe for the password: only that it failed', () => {
		for (const status of [400, 403]) {
			expect(said(answered(status))).toBe(m.auth_error_unknown());
		}
		expect(said(answered(404))).toBe(m.common_error_site_changed());
	});

	it('too many tries: when to try again', () => {
		expect(said(answered(429))).toBe(aMinuteOn());
	});
});

/** The canteen's answers as recorded for the Android app (data-api/src/test/resources/compass). */
describe('the canteen’s recorded refusals, in the app’s words', () => {
	it('of an email address', () => {
		const said = (messaggio: string) => {
			const reply = parseEmailCheck(JSON.stringify({ status: 'error', messaggio }));
			return reply.ok ? undefined : emailRefusalText(reply.message);
		};
		expect(
			said('<strong style="color:red"><i></i> La mail specificata è già stata utilizzata.</strong>')
		).toBe(m.mensa_signup_email_taken());
		expect(said('La mail inserita non è valida.')).toBe(m.mensa_reset_error_invalid_email());
		expect(said(WORDS)).toBe(m.common_error_rejected());
		expect(said('')).toBe(m.common_error_rejected());
	});

	it('of a sign-up, each once', () => {
		const said = (...reasons: string[]) => {
			const reply = parseSubmitReply(
				`<form class="registration_form"></form><div class="bs-callout avvisi">ATTENZIONE: il modulo contiene degli errori. Correggi i seguenti errori e riprova:<br> - ${reasons.join('<br> - ')}<br></div>`
			);
			return reply.kind === 'refused' ? signUpRefusalTexts(reply.reasons) : undefined;
		};
		expect(
			said(
				'Captcha non valido.',
				'La password non rispetta i criteri minimi di sicurezza. Scegline una di almeno 8 caratteri',
				'La tua password deve contenere 1 carattere maiuscolo, 1 carattere minuscolo, 1 numero ed 1 carattere speciale.'
			)
		).toEqual([m.mensa_reset_error_captcha(), m.coffeecapp_password_weak()]);
		expect(said('Le password non coincidono.')).toEqual([m.mensa_password_mismatch()]);
		expect(said('La mail specificata è già stata utilizzata.')).toEqual([
			m.mensa_signup_email_taken()
		]);
		expect(said(WORDS, 'Altre parole')).toEqual([m.common_error_rejected()]);
		expect(signUpRefusalTexts([])).toEqual([m.common_error_rejected()]);
	});

	it('of an activation code', () => {
		const said = (words: string) => {
			const reply = parseActivationReply(`<p class="center enfasi">ERRORE</p><p>${words}</p>`);
			return reply.ok ? undefined : activationRefusalText(reply.message);
		};
		expect(
			said("L'attivazione del tuo account non è andata a buon fine. Abbiamo rilevato un errore.")
		).toBe(m.coffeecapp_action_failed());
		expect(said('Codice di attivazione non valido.')).toBe(m.attendance_msg_code_unrecognized());
	});

	it('of a new password', () => {
		const said = (status: number, body: string) => {
			const reply = parsePasswordResetReply(status, body);
			return reply.kind === 'sent' ? undefined : resetRefusalText(reply);
		};
		const refused = (messaggio: string) => JSON.stringify({ status: 'error', messaggio });
		expect(said(400, refused('La mail inserita non è valida.'))).toBe(
			m.mensa_reset_error_invalid_email()
		);
		expect(said(400, refused('Account non trovato.'))).toBe(m.mensa_reset_error_unknown_email());
		expect(said(400, refused('Captcha non valido.'))).toBe(m.mensa_reset_error_captcha());
		expect(said(400, refused('Recupero password non abilitato.'))).toBe(
			m.mensa_reset_error_unavailable()
		);
		expect(said(400, refused(WORDS))).toBe(m.mensa_reset_error_unavailable());
		expect(said(429, refused('Troppe richieste, riprova più tardi.'))).toBe(aMinuteOn());
		expect(said(429, '<html><body>Too Many Requests</body></html>')).toBe(aMinuteOn());
	});
});
