import {
	AffluencesError,
	type AffluencesDeviceAuth,
	type AffluencesReservationResult
} from '@mybicocca/data-api/affluences';
import { LocalDate, LocalTime } from '@mybicocca/data-api/runtime';
import { errorMessage } from '#lib/data/errorMessage.ts';
import { DataFailure, toDataError, type DataError } from '#lib/data/errors.ts';
import { mutate } from '#lib/data/query.svelte.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import type { IsoDate } from '#lib/format/days.ts';
import { m } from '#lib/paraglide/messages.js';
import { telemetry } from '#lib/telemetry/index.ts';
import { libraryLinks, type LibraryLink } from './account.svelte.ts';
import { endMinutes } from './model.ts';
import { reservationWrites } from './queries.ts';

const notLinked = () =>
	new DataFailure({ kind: 'auth', service: 'affluences', reason: 'reauth_required' });

const time = (minutes: number) => new LocalTime(Math.floor(minutes / 60), minutes % 60);

export interface BookingRequest {
	siteId: string;
	seatId: number;
	day: IsoDate;
	/** Minutes of the day, site time. */
	start: number;
	duration: number;
	/** Sent only when the seat asks for one. */
	note: string | null;
	/** Sent only when the seat asks for one. */
	phone: string | null;
}

/**
 * A seat booked at once, one the student still has to confirm from Affluences' email, or no answer
 * that tells: the student is sent to where they can see it (the email, or with a link their
 * bookings), never told that the seat is theirs, nor that it is not.
 */
export type BookingOutcome =
	| { state: 'booked'; id: number | null }
	| { state: 'awaiting' | 'unclear'; email: string; linked: boolean };

/**
 * What Affluences made of a booking. No live answer to a booking without a token has been seen yet,
 * so without a link only the result that says so in words counts as booked. A flag alone or a code
 * to enter with does not. With a link the booking's id is enough where there is no such word; one
 * that isn't known tells nothing, whatever comes with it.
 */
export function bookingOutcome(
	result: AffluencesReservationResult,
	email: string,
	linked: boolean
): BookingOutcome {
	const writtenTo = result.email?.trim() || email;
	if (result.userValidation || result.success === 'reservation_confirm_request_send') {
		return { state: 'awaiting', email: writtenTo, linked };
	}
	return result.success === 'reservation_confirmed_send' ||
		(linked && result.success === null && result.reservationId !== null)
		? { state: 'booked', id: result.reservationId }
		: { state: 'unclear', email: writtenTo, linked };
}

/**
 * Whether Affluences surely did not book: it answered, and said no. Without an answer, or with one
 * that broke on the way, the seat may be booked all the same.
 */
export function refusedBooking(error: DataError): boolean {
	return (
		(error.kind === 'rejected' && error.status !== 408) ||
		error.kind === 'not_found' ||
		error.kind === 'auth' ||
		error.kind === 'forbidden'
	);
}

/**
 * Books a seat. The linked account's booking is confirmed at once, with the linked email: the token
 * belongs to that address. Without a link the university's email books it, and Affluences writes to
 * it: the seat is lost unless the student confirms it from there within two hours.
 *
 * A booking sent whose answer is lost is `unclear`, not a failure: made again, it could be a second one.
 *
 * @throws DataFailure When Affluences refuses: the seat was taken meanwhile, the email is not
 * accepted, a phone number is needed.
 */
export async function bookSeat(
	scope: SessionScope,
	link: LibraryLink,
	request: BookingRequest
): Promise<BookingOutcome> {
	const { auth } = link;
	const email = auth ? link.email : scope.account.username;
	const day = LocalDate.parse(request.day);
	if (!email || day === undefined) throw notLinked();
	const linked = auth !== undefined;
	const sent = mutate(
		() =>
			scope.api.affluences.reservations.createReservation(
				request.seatId,
				{
					email,
					date: day,
					startTime: time(request.start),
					endTime: time(endMinutes(request.start, request.duration)),
					personCount: 1,
					authType: null,
					note: request.note,
					userFirstName: null,
					userLastName: null,
					userPhone: request.phone,
					userDeviceToken: null
				},
				{ auth }
			),
		{ invalidate: reservationWrites(scope, request.siteId), name: 'library_book' }
	);
	try {
		return bookingOutcome(await sent, email, linked);
	} catch (error) {
		// Refused with the link's token: the booking was not looked at, and the link may be over.
		if (auth && toDataError(error).kind === 'auth') {
			throw await libraryLinks.refused(scope.account, scope.api.affluences, auth, error);
		}
		if (refusedBooking(toDataError(error))) throw error;
		return { state: 'unclear', email, linked };
	}
}

const alreadyGone = (error: DataError) =>
	error.kind === 'not_found' || (error.kind === 'rejected' && !!error.code?.includes('not_found'));

/**
 * Cancels the booking a cancellation token stands for; one that is already gone counts as
 * cancelled. The token is the credential: no account is needed.
 *
 * @throws DataFailure When Affluences refuses or can't be reached.
 */
export function cancelBooking(scope: SessionScope, cancellationToken: string): Promise<void> {
	// Timed around the whole cancel, so a booking already gone counts as the success it is here.
	return telemetry.trace('library_cancel', async () => {
		try {
			await mutate(() => scope.api.affluences.reservations.cancelReservation(cancellationToken), {
				invalidate: reservationWrites(scope)
			});
		} catch (error) {
			if (!alreadyGone(toDataError(error))) throw error;
		}
	});
}

/**
 * Records attendance with the code the library shows; Affluences matches it with the linked email.
 *
 * @throws DataFailure With code `invalid_validation_code` when the code doesn't match.
 */
export async function checkIn(scope: SessionScope, link: LibraryLink, code: string): Promise<void> {
	const email = link.email;
	if (!email) throw notLinked();
	await mutate(
		() =>
			scope.api.affluences.reservations.validateReservation({
				validationCode: code.trim(),
				email
			}),
		{ invalidate: reservationWrites(scope) }
	);
}

/** The sentence for a failed check-in. */
export function checkInFailure(error: unknown): string {
	const failure = toDataError(error);
	if (failure.kind === 'rejected' && failure.code === AffluencesError.InvalidValidationCode) {
		return m.library_invalid_code();
	}
	return failure.kind === 'rejected' ? m.library_presence_failed() : errorMessage(failure);
}

/** The sentence for a failed booking or cancellation: the cause when it's the network's. */
export function writeFailure(fallback: () => string) {
	return (error: unknown): string => {
		const failure = toDataError(error);
		return failure.kind === 'rejected' || failure.kind === 'unknown' || failure.kind === 'decode'
			? fallback()
			: errorMessage(failure);
	};
}

/** Whether Affluences wants a phone number the seat's listing did not ask for. */
export function asksPhone(error: unknown): boolean {
	const failure = toDataError(error);
	return failure.kind === 'rejected' && failure.code === AffluencesError.PhoneRequired;
}

/** The sentence for a failed booking. */
export function bookingFailure(error: unknown, email: string): string {
	const failure = toDataError(error);
	if (asksPhone(error)) return m.library_error_phone_required_body();
	if (failure.kind === 'rejected' && failure.code === AffluencesError.EmailRequirementsDoNotMatch) {
		return m.library_error_email_not_allowed_body({ email });
	}
	return writeFailure(m.library_retry_soon)(error);
}

/**
 * What went wrong when asking for the link to `email`'s bookings: Affluences only sends it to an
 * address with a booking, and one booked a moment ago counts once it is confirmed.
 */
export function linkFailure(
	error: unknown,
	email: string,
	justBooked = false
): { title: string; body: string } {
	const failure = toDataError(error);
	const status = 'status' in failure ? failure.status : undefined;
	if (
		failure.kind === 'not_found' ||
		(failure.kind === 'rejected' && failure.code === AffluencesError.NotFound)
	) {
		return justBooked
			? {
					title: m.library_error_confirm_booking_first_title(),
					body: m.library_error_confirm_booking_first_body({ email })
				}
			: {
					title: m.library_error_no_reservations_title(),
					body: m.library_error_no_reservations_body({ email })
				};
	}
	if (status === 429) {
		return {
			title: m.library_error_rate_limited_title(),
			body: m.library_error_rate_limited_body()
		};
	}
	return { title: m.library_send_failed(), body: errorMessage(failure) };
}

/**
 * Emails `email` a validation link; once it is opened, the email belongs to the signed-in account.
 *
 * @returns The request to poll until the link is opened.
 * @throws DataFailure When Affluences refuses or can't be reached.
 */
export async function requestLink(scope: SessionScope, email: string): Promise<string> {
	const { affluences } = scope.api;
	const ask = async (auth: AffluencesDeviceAuth) =>
		mutate(() => affluences.account.requestEmailValidation({ email }, auth));
	const device = await libraryLinks.deviceAuth(affluences);
	const answer = await ask(device).catch(async (error: unknown) => {
		// This browser's key doesn't count any more; the student never sees it, so it is renewed, once.
		if (toDataError(error).kind !== 'auth') throw error;
		return ask(await libraryLinks.renewDevice(affluences));
	});
	if (!answer.requestUuid) {
		throw new DataFailure({ kind: 'decode', detail: 'Affluences sent no request uuid' });
	}
	return answer.requestUuid;
}

/**
 * Whether the emailed link was opened; if so `email` is linked to the signed-in account.
 *
 * @throws DataFailure When Affluences refuses or can't be reached.
 */
export async function pollLink(
	scope: SessionScope,
	email: string,
	requestUuid: string
): Promise<boolean> {
	const auth = await libraryLinks.deviceAuth(scope.api.affluences);
	let token: string | null;
	try {
		token = (await scope.api.affluences.account.pollEmailValidation(requestUuid, auth)).authToken;
	} catch (error) {
		const failure = toDataError(error);
		if (failure.kind === 'not_found') return false;
		throw new DataFailure(failure, { cause: error });
	}
	if (!token) return false;
	await libraryLinks.link(scope.account, email, token);
	return true;
}
