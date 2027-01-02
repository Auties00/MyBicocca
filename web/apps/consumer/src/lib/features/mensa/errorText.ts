import { errorMessage, isTooManyTries, tooManyTries } from '#lib/data/errorMessage.ts';
import { toDataError, type DataError } from '#lib/data/errors.ts';
import { m } from '#lib/paraglide/messages.js';
import { isLinkEnded } from './link.ts';
import type { MensaPasswordResetReply } from './passwordReset.ts';

function isDataError(error: unknown): error is DataError {
	return typeof error === 'object' && error !== null && 'kind' in error;
}

/**
 * What the app says of a canteen failure. Never the canteen's own words, which are Italian only and can
 * be anything (an order's page adds them: refusedOrder), nor an error's own, which are the code's and in
 * English. Where the canteen refused or the
 * app knows nothing, `fallback`: what was being done. At a sign-in (`signIn`) `fallback` asks to
 * check the password, so only where the canteen refused that: a 401, or a refusal it gave a reason for.
 */
export function mensaErrorText(
	thrown: unknown,
	fallback?: string,
	{ signIn = false }: { signIn?: boolean } = {}
): string {
	const failure = isDataError(thrown) ? thrown : toDataError(thrown);
	if (isTooManyTries(failure)) return tooManyTries();
	if (isLinkEnded(failure)) return (signIn && fallback) || m.mensa_link_ended();
	switch (failure.kind) {
		case 'rejected':
		case 'forbidden':
			if (signIn && !failure.message) return m.auth_error_unknown();
			return fallback ?? m.common_error_rejected();
		case 'not_found':
			return signIn ? m.common_error_site_changed() : errorMessage(failure);
		case 'unknown':
			return failure.storageNotAnswering || !fallback ? errorMessage(failure) : fallback;
		default:
			return errorMessage(failure);
	}
}

/** What the page says of an order, and the canteen's own reason under it. */
export interface OrderFailure {
	text: string;
	reason?: string;
}

/** Markup, code, or a program's English: nothing for the student to read. Not "the", a drink here. */
const NOT_A_SENTENCE =
	/[<>{}[\]|\\=_]|&#?\w+;|::|https?:|\b(is|are|was|not|to|of|for|on|by|with|must|cannot|required|unavailable|entity|large|token|error|exception|failed|invalid|denied|bad|found|conflict|requests?|unauthorized|forbidden|null|undefined|sql)\b/i;
/** A full tray's dishes, each with its category. */
const LONGEST_REASON = 400;

/**
 * Why an order, or the dishes for one, didn't go through. Only the canteen knows of a closed pick-up time
 * or a dish that is sold out: where it refused and says why in a sentence, that is kept. Its first
 * paragraph alone: its rules follow.
 */
export function refusedOrder(error: unknown, fallback?: string): OrderFailure {
	const text = mensaErrorText(error, fallback);
	const failure = toDataError(error);
	if (failure.kind !== 'rejected' && failure.kind !== 'forbidden') return { text };
	if (isTooManyTries(failure)) return { text };
	const reason = (failure.message ?? '')
		.trim()
		.split(/\n\s*\n/)[0]
		.replace(/\s+/g, ' ')
		.trim();
	const readable =
		/^[\p{L}\p{N}«"“(-].*\p{L} \S*\p{L}/u.test(reason) &&
		reason.length <= LONGEST_REASON &&
		!NOT_A_SENTENCE.test(reason);
	return readable ? { text, reason } : { text };
}

/** What the canteen objects to in an email address. */
function emailText(reason: string): string | undefined {
	if (/già (stata |stato )?(utilizzat|registrat)|in uso/i.test(reason)) {
		return m.mensa_signup_email_taken();
	}
	return /mail.*non (è )?valid/i.test(reason) ? m.mensa_reset_error_invalid_email() : undefined;
}

/** Why the canteen doesn't take an email address for a new account. */
export function emailRefusalText(reason: string): string {
	return emailText(reason) ?? m.common_error_rejected();
}

/** Why the canteen refused a sign-up: each reason once, those the app doesn't know as one. */
export function signUpRefusalTexts(reasons: readonly string[]): string[] {
	const said = reasons.map((reason) => {
		if (/captcha/i.test(reason)) return m.mensa_reset_error_captcha();
		if (/password.*coincid/i.test(reason)) return m.mensa_password_mismatch();
		if (/password/i.test(reason)) return m.coffeecapp_password_weak();
		return emailRefusalText(reason);
	});
	return said.length ? [...new Set(said)] : [m.common_error_rejected()];
}

/** Why the canteen sent no link for a new password. */
export function resetRefusalText(
	reply: Exclude<MensaPasswordResetReply, { kind: 'sent' }>
): string {
	switch (reply.kind) {
		case 'invalid_email':
			return m.mensa_reset_error_invalid_email();
		case 'unknown_account':
			return m.mensa_reset_error_unknown_email();
		case 'captcha_invalid':
			return m.mensa_reset_error_captcha();
		case 'too_many_tries':
			return tooManyTries();
		case 'disabled':
		case 'server_error':
			return m.mensa_reset_error_unavailable();
	}
}

/** Why the canteen didn't activate the account: mostly it says only that it failed. */
export function activationRefusalText(reason: string): string {
	return /codice.*(non (è )?valid|errat)/i.test(reason)
		? m.attendance_msg_code_unrecognized()
		: m.coffeecapp_action_failed();
}
