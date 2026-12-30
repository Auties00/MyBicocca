import { errorMessage } from '#lib/data/errorMessage.ts';
import { toDataError } from '#lib/data/errors.ts';
import { m } from '#lib/paraglide/messages.js';

/**
 * Why Affluences sent no link, or didn't say whether it was opened. No session is part of either: a
 * refused key is this browser's own, which the student never sees.
 */
export function linkErrorText(error: unknown): string {
	const failure = toDataError(error);
	if ('status' in failure && failure.status === 429) return m.library_error_rate_limited_body();
	return failure.kind === 'auth' ? m.common_error_rejected() : errorMessage(failure);
}
