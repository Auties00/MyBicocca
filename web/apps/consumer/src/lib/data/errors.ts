import type { RelayErrorCode } from '@mybicocca/relay/protocol';
import { AffluencesError } from '@mybicocca/data-api/affluences';
import { EasyStaffError, EasyStaffPlanningError } from '@mybicocca/data-api/easystaff';
import { KalturaError, MoodleError, MoodleWebError } from '@mybicocca/data-api/elearning';
import { Esse3Error } from '@mybicocca/data-api/esse3';
import { CoffeecAppError } from '@mybicocca/data-api/coffeecapp';
import { CompassError } from '@mybicocca/data-api/compass';
import { DecodeError, ScrapeError } from '@mybicocca/data-api/runtime';
import { CredentialsRefusedError } from '#lib/api/auth/esse3Token.ts';
import { MoodleSessionRenewalError } from '#lib/api/auth/moodleAutologin.ts';
import {
	LoginError,
	NetworkError,
	ReauthRequiredError,
	RelayError,
	ServiceDownError
} from '#lib/api/errors.ts';
import { silent } from './silent.ts';

export type Service =
	| 'esse3'
	| 'moodle'
	| 'moodleWeb'
	| 'kaltura'
	| 'easyStaff'
	| 'planning'
	| 'affluences'
	| 'compass'
	| 'coffeecApp';

/** Every failure the data layer reports, by what the UI can say or do about it. */
export type DataError =
	/** The device is offline. */
	| { kind: 'offline' }
	/** No answer while online: DNS, TLS, a dropped connection. */
	| { kind: 'network' }
	| { kind: 'timeout' }
	/** The relay refused the request itself; upstream never saw it. */
	| { kind: 'relay'; code: RelayErrorCode; status: number }
	/** Only the user can restore access: a wrong password, or a sign-in the service ended. */
	| {
			kind: 'auth';
			service: Service;
			reason: 'bad_credentials' | 'reauth_required';
	  }
	/** `message` is the service's own explanation, when it gave one. */
	| { kind: 'forbidden'; service: Service; code?: string; message?: string }
	| { kind: 'not_found'; service: Service }
	/**
	 * A business error, such as a closed exam booking. `message` is the service's own explanation
	 * as it sent it (Esse3's `retErrMsg` in Italian, Moodle's in the app's language), or '' when it
	 * sent none.
	 */
	| { kind: 'rejected'; service: Service; status: number; code?: string; message: string }
	/** A 5xx, a maintenance page, or a login chain that broke (status 0). */
	| { kind: 'unavailable'; service: Service; status: number }
	/** A download answered with a page that is neither the file nor the sign-in page. */
	| { kind: 'no_file'; service: Service }
	/** The answer didn't have the expected shape: the site likely changed. */
	| { kind: 'decode'; detail: string }
	/**
	 * A bug: anything else. With `storageNotAnswering`, none: this browser's own storage gave no answer
	 * (idb.ts), so nothing is known, neither of the data nor of what was being sent.
	 */
	| { kind: 'unknown'; detail: string; storageNotAnswering?: true };

/** Carries a {@link DataError} where an `Error` must be thrown, such as from `mutate`. */
export class DataFailure extends Error {
	override readonly name = 'DataFailure';

	constructor(
		readonly error: DataError,
		options?: ErrorOptions
	) {
		super(error.kind, options);
	}
}

/** The {@link DataError} for anything a load or a mutation threw. */
export function toDataError(error: unknown): DataError {
	if (error instanceof DataFailure) return error.error;
	if (error instanceof CredentialsRefusedError)
		return { kind: 'auth', service: 'esse3', reason: 'bad_credentials' };
	if (error instanceof Esse3Error) return fromStatus('esse3', error);
	if (error instanceof CompassError) return fromStatus('compass', error);
	if (error instanceof CoffeecAppError) return fromStatus('coffeecApp', error);
	if (error instanceof MoodleError) return fromMoodle(error);
	if (error instanceof MoodleWebError) return fromStatus('moodleWeb', error);
	if (error instanceof KalturaError) return fromStatus('kaltura', error);
	if (error instanceof EasyStaffPlanningError) return fromPlanning(error);
	if (error instanceof EasyStaffError) return fromStatus('easyStaff', error);
	if (error instanceof AffluencesError) return fromAffluences(error);
	// A login chain that broke for another reason than the password: the service can't be
	// signed into right now, which the user can't fix by typing it again.
	if (error instanceof LoginError) {
		return error.badCredentials
			? { kind: 'auth', service: error.service, reason: 'bad_credentials' }
			: { kind: 'unavailable', service: error.service, status: 0 };
	}
	if (error instanceof MoodleSessionRenewalError) {
		// Whether a refusal needs the student is for the account's session to say (ReauthRequiredError).
		const status = error.kind === 'rate_limited' ? 429 : 0;
		return { kind: 'unavailable', service: 'moodleWeb', status };
	}
	if (error instanceof ServiceDownError) {
		return { kind: 'unavailable', service: error.service, status: 0 };
	}
	if (error instanceof ReauthRequiredError) {
		return { kind: 'auth', service: error.service, reason: 'reauth_required' };
	}
	if (error instanceof RelayError) {
		// The browser had sent it before and lost the answer: like any lost one, neither a yes nor a no.
		if (error.code === 'upstream_timeout' || error.code === 'already_sent')
			return { kind: 'timeout' };
		if (error.code === 'upstream_unreachable') return offlineOr({ kind: 'network' });
		return { kind: 'relay', code: error.code, status: error.status };
	}
	if (error instanceof NetworkError) {
		return error.offline ? { kind: 'offline' } : offlineOr({ kind: 'network' });
	}
	if (error instanceof DOMException && error.name === 'TimeoutError') return { kind: 'timeout' };
	if (
		error instanceof ScrapeError ||
		error instanceof DecodeError ||
		error instanceof SyntaxError
	) {
		return { kind: 'decode', detail: error.message };
	}
	return {
		kind: 'unknown',
		detail: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
		...(silent(error) && { storageNotAnswering: true })
	};
}

/** An answer that says no, or a relay that let nothing through; 408 and 499 only say that nobody waited longer. */
export function isRefusal(error: DataError): boolean {
	return error.kind === 'rejected'
		? error.status !== 408 && error.status !== 499
		: ['auth', 'forbidden', 'not_found', 'relay'].includes(error.kind);
}

/** What the SDK's service errors share: an HTTP status, the body's code, and its message. */
interface ServiceError {
	readonly status: number;
	readonly code: string | undefined;
	readonly serverMessage: string | undefined;
}

/** The server's own message (Esse3's `retErrMsg`, Moodle's exception message), or '' when it sent none. */
export function serverMessage(error: ServiceError): string {
	return error.serverMessage?.trim() ?? '';
}

function fromStatus(service: Service, error: ServiceError): DataError {
	const { status } = error;
	// The university's sign-in was checked by then: this one thing is not the student's to see. What it
	// says ("Unauthorized") is no reason to show.
	if (status === 401 && (service === 'esse3' || service === 'moodleWeb')) {
		return { kind: 'forbidden', service };
	}
	if (status === 401) return { kind: 'auth', service, reason: 'reauth_required' };
	if (status === 403) return forbidden(service, error);
	if (status === 404) return { kind: 'not_found', service };
	if (status >= 500) return { kind: 'unavailable', service, status };
	return rejected(service, error);
}

function forbidden(service: Service, error: ServiceError): DataError {
	const message = serverMessage(error);
	return {
		kind: 'forbidden',
		service,
		...(error.code === undefined ? {} : { code: error.code }),
		...(message === '' ? {} : { message })
	};
}

function rejected(service: Service, error: ServiceError): DataError {
	return {
		kind: 'rejected',
		service,
		status: error.status,
		...(error.code === undefined ? {} : { code: error.code }),
		message: serverMessage(error)
	};
}

/** Moodle answers errors with status 200 and an error code. */
function fromMoodle(error: MoodleError): DataError {
	switch (error.code) {
		case MoodleError.InvalidToken:
			return { kind: 'auth', service: 'moodle', reason: 'reauth_required' };
		// "Course or activity not accessible", whatever its name says.
		case 'requireloginerror':
		case MoodleError.AccessException:
		case 'nopermissions':
		case 'requireloginerror_guest':
			return forbidden('moodle', error);
		default:
			return error.status >= 500 || SERVER_FAILURES.test(error.code ?? '')
				? { kind: 'unavailable', service: 'moodle', status: error.status }
				: rejected('moodle', error);
	}
}

/** Moodle's exceptions for its own failures (database, connections, maintenance), as opposed to refusals. */
const SERVER_FAILURES = /^(dml\w*exception|dbconnectionfailed|sitemaintenance)$/;

function fromPlanning(error: EasyStaffPlanningError): DataError {
	if (
		error.code === EasyStaffPlanningError.NotFound ||
		error.code === EasyStaffPlanningError.ReservationNotFound
	) {
		return { kind: 'not_found', service: 'planning' };
	}
	return fromStatus('planning', error);
}

function fromAffluences(error: AffluencesError): DataError {
	if (error.status === 401 || error.code === AffluencesError.MissingAuthToken) {
		return { kind: 'auth', service: 'affluences', reason: 'reauth_required' };
	}
	if (error.code === AffluencesError.NotValidatedYet)
		return { kind: 'not_found', service: 'affluences' };
	return fromStatus('affluences', error);
}

function offlineOr(error: DataError): DataError {
	return typeof navigator !== 'undefined' && !navigator.onLine ? { kind: 'offline' } : error;
}
