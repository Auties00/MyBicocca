import { CompassError } from '@mybicocca/data-api/compass';
import { errorMessage } from '#lib/data/errorMessage.ts';
import { DataFailure, toDataError, type DataError } from '#lib/data/errors.ts';
import { m } from '#lib/paraglide/messages.js';
import { isLinkEnded } from './link.ts';
import { cleanServerMessage } from './model.ts';

function isDataError(error: unknown): error is DataError {
	return typeof error === 'object' && error !== null && 'kind' in error;
}

/**
 * What the canteen page says of a failure: the service's own words where it gave some, else what the
 * app says of the failure. Never an error's own words, which are the code's and in English
 * ("IndexedDB did not answer", a sign-in the service refused): where the app has nothing to say,
 * `fallback`. At a sign-in (`signIn`) a refusal is the sign-in's, not a link that ended: `fallback`.
 */
export function mensaErrorText(
	thrown: unknown,
	fallback: string = m.mensa_order_failed(),
	{ signIn = false }: { signIn?: boolean } = {}
): string {
	const said = (failure: DataError) =>
		!isLinkEnded(failure) ? errorMessage(failure) : signIn ? fallback : m.mensa_link_ended();
	const error = thrown instanceof DataFailure ? thrown.error : thrown;
	if (error instanceof CompassError) {
		const clean = cleanServerMessage(error.serverMessage);
		if (clean) return clean;
	}
	if (isDataError(error)) {
		if ((error.kind === 'rejected' || error.kind === 'forbidden') && error.message) {
			const clean = cleanServerMessage(error.message);
			if (clean) return clean;
		}
		return said(error);
	}
	const failure = toDataError(error);
	if (failure.kind === 'unknown' && !failure.storageNotAnswering) return fallback;
	return said(failure);
}
