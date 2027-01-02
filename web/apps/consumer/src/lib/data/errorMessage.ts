import { formatTime } from '#lib/format/dates.ts';
import { m } from '#lib/paraglide/messages.js';
import type { DataError } from './errors.ts';

const MINUTE = 60_000;

/** A service counts the tries (429) and says no more: when to try again, a full minute from now at least. */
export function tooManyTries(): string {
	const until = Math.ceil(Date.now() / MINUTE + 1) * MINUTE;
	return m.settings_pin_wait({ time: formatTime(until) });
}

export function isTooManyTries(error: DataError): boolean {
	return 'status' in error && error.status === 429;
}

/**
 * What to tell the user about `error`: the kind of failure, and the service's own explanation of
 * a refusal only where it speaks the user's language: Moodle's web services answer in the language
 * the app asks for. Esse3's are Italian-only and often technical: a feature that knows its
 * refusals reads `message` from the error itself.
 */
export function errorMessage(error: DataError): string {
	switch (error.kind) {
		case 'offline':
			return m.common_error_offline();
		case 'timeout':
			return m.common_error_timeout();
		case 'network':
			return m.common_error_network();
		case 'unavailable':
			return m.common_error_unavailable();
		case 'auth':
			return m.common_error_session_expired();
		case 'forbidden':
			return m.common_error_forbidden();
		case 'not_found':
			return m.common_error_not_found();
		case 'rejected':
			return error.service === 'moodle' && error.message !== ''
				? m.common_error_rejected_reason({ reason: error.message })
				: m.common_error_rejected();
		case 'no_file':
			return m.common_error_no_file();
		case 'decode':
			return m.common_error_site_changed();
		case 'relay':
			return m.common_error_unexpected();
		case 'unknown':
			return error.storageNotAnswering
				? m.common_error_storage_not_answering()
				: m.common_error_unexpected();
	}
}
