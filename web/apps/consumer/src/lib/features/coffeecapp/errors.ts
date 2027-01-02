import { errorMessage, isTooManyTries, tooManyTries } from '#lib/data/errorMessage.ts';
import { toDataError } from '#lib/data/errors.ts';
import { m } from '#lib/paraglide/messages.js';
import type { DispenserError } from './dispenserSession.svelte.ts';
import { CardsPausedError, accountFailure, tagFailure } from './model.ts';
import { SignInRefusedError, isLinkEnded } from './session.ts';

/** A failed CoffeecApp action in a sentence: the data layer's wording, else a generic retry. */
export function describeError(
	error: unknown,
	fallback: string = m.coffeecapp_action_failed()
): string {
	if (error instanceof CardsPausedError) return m.coffeecapp_cards_paused();
	const data = toDataError(error);
	if (isLinkEnded(data)) return m.coffeecapp_link_ended();
	return data.kind === 'unknown' || data.kind === 'rejected' ? fallback : errorMessage(data);
}

/**
 * Why a sign-in failed: the student's data only where CoffeecApp surely refused them. What it answers to
 * a wrong password is recorded nowhere, so a refusal it doesn't explain claims nothing.
 */
export function signInErrorText(error: unknown): string {
	if (error instanceof SignInRefusedError) return m.coffeecapp_sign_in_failed();
	const data = toDataError(error);
	if (isTooManyTries(data)) return tooManyTries();
	switch (data.kind) {
		case 'rejected':
		case 'forbidden':
			return m.auth_error_unknown();
		case 'auth':
		case 'not_found':
			return m.common_error_site_changed();
		default:
			return describeError(error);
	}
}

/** A rejected account change, naming the field BitX objected to when it said which. */
export function describeAccountError(error: unknown, fallback?: string): string {
	switch (accountFailure(error)) {
		case 'wrong_password':
			return m.coffeecapp_password_wrong_old();
		case 'new_password':
			return m.coffeecapp_password_rejected();
		case 'code':
			return m.coffeecapp_phone_code_invalid();
		case 'other':
			return describeError(error, fallback);
	}
}

export function describeTagError(error: unknown): string {
	switch (tagFailure(error)) {
		case 'invalid':
			return m.coffeecapp_tag_unknown();
		case 'in_use':
			return m.coffeecapp_tag_in_use();
		case 'other':
			return describeError(error, m.coffeecapp_tag_link_failed());
	}
}

/** What became of paying at a machine, as its dialog says it, or a toast once that is gone. */
export function dispenserErrorText(kind: DispenserError): { title: string; body: string } {
	switch (kind) {
		case 'invalid_qr':
			return {
				title: m.coffeecapp_dispenser_invalid_title(),
				body: m.coffeecapp_dispenser_invalid()
			};
		case 'bill_qr':
			return {
				title: m.coffeecapp_dispenser_invalid_title(),
				body: m.coffeecapp_dispenser_bill()
			};
		case 'low_balance':
			return { title: m.coffeecapp_dispenser_low_title(), body: m.coffeecapp_wallet_low() };
		case 'rejected':
			return {
				title: m.coffeecapp_dispenser_rejected_title(),
				body: m.coffeecapp_dispenser_rejected()
			};
		case 'bluetooth_unsupported':
			return {
				title: m.coffeecapp_dispenser_offline_title(),
				body: m.coffeecapp_dispenser_bluetooth_unsupported()
			};
		case 'bluetooth_off':
			return {
				title: m.coffeecapp_dispenser_offline_title(),
				body: m.coffeecapp_dispenser_bluetooth_off()
			};
		case 'offline_failed':
			return {
				title: m.coffeecapp_dispenser_offline_failed_title(),
				body: m.coffeecapp_dispenser_offline_failed()
			};
		case 'unconfirmed':
			return {
				title: m.coffeecapp_dispenser_offline_failed_title(),
				body: m.coffeecapp_dispenser_unconfirmed()
			};
		case 'unclear':
			return {
				title: m.coffeecapp_dispenser_unclear_title(),
				body: m.coffeecapp_dispenser_unclear()
			};
		case 'lost':
			return { title: m.coffeecapp_dispenser_lost_title(), body: m.coffeecapp_dispenser_lost() };
	}
}
