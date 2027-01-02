import type {
	EasyStaffPlanningApi,
	EasyStaffPlanningReservationResult
} from '@mybicocca/data-api/easystaff';
import type { JsonValue } from '@mybicocca/data-api/runtime';
import { wasUnsent } from '#lib/api/errors.ts';
import { toDataError } from '#lib/data/errors.ts';
import type { IsoDate } from '#lib/format/days.ts';
import { romeInstant } from '#lib/format/rome.ts';
import { telemetry } from '#lib/telemetry/index.ts';
import { sectionValues, type FieldValues } from './form.ts';
import type { Reservation } from './reservation.ts';
import type { Offering, Slot } from './slots.ts';

const PORTAL_CODE = 'unimib-segreteria';
const TIME_ZONE = 'Europe/Rome';

/** Why a booking stopped before the portal could refuse it. */
export type BookingRefusal =
	/** No time is picked: none was, or the one picked was taken meanwhile. */
	| 'slot'
	/** The form has no email to key the reservation by. */
	| 'email'
	/** The portal wants a reCAPTCHA, which only its own page can solve. */
	| 'captcha'
	/** The portal held the slot but sent no code, without which the booking couldn't be managed. */
	| 'no_code';

export class BookingRefused extends Error {
	override readonly name = 'BookingRefused';

	constructor(readonly reason: BookingRefusal) {
		super(`Booking refused: ${reason}`);
	}
}

/**
 * The portal held the slot but didn't say it confirmed it. `cause` is why; `released` tells whether
 * the booking was then surely let go. If not, a refused one blocks the slot until it lapses, within
 * half an hour, and one whose answer was lost may be confirmed.
 */
export class ConfirmationFailed extends Error {
	override readonly name = 'ConfirmationFailed';

	constructor(
		override readonly cause: unknown,
		readonly released: boolean
	) {
		super('Booking not confirmed', { cause });
	}
}

/** The phases a booking goes through, for the page to tell. */
export type BookingStep = 'checking' | 'holding' | 'confirming';

export interface BookingRequest {
	service: { id: number; name: string; group: string | null };
	offering: Offering;
	date: IsoDate;
	slot: Slot;
	email: string;
	values: FieldValues;
}

/** The entry id the portal returns, a bare number or an object with its id. */
export function entryIdOf(entry: JsonValue | null): number | null {
	if (typeof entry === 'number' && Number.isInteger(entry)) return entry;
	if (typeof entry === 'string' && /^\d+$/.test(entry)) return Number(entry);
	if (entry !== null && typeof entry === 'object' && !Array.isArray(entry)) {
		return entryIdOf(entry.id ?? null);
	}
	return null;
}

const blankToNull = (value: string | null) => value?.trim() || null;

function reservationFrom(
	request: BookingRequest,
	result: EasyStaffPlanningReservationResult,
	code: string,
	start: number,
	now: number
): Reservation {
	const echoedStart = result.startTimeEpochSeconds;
	const echoedEnd = result.endTimeEpochSeconds;
	return {
		code,
		email: request.email,
		entryId: entryIdOf(result.entry),
		serviceId: request.service.id,
		serviceName: request.service.name,
		serviceGroup: request.service.group,
		areaName: request.offering.areaName,
		areaAddress: request.offering.areaAddress,
		start: echoedStart === null ? start : echoedStart * 1000,
		end: echoedEnd === null ? start + request.offering.durationSeconds * 1000 : echoedEnd * 1000,
		qrCode: blankToNull(result.qrCode),
		webConferenceUrl: blankToNull(result.webConferenceUrl),
		createdAt: now
	};
}

/**
 * Books a slot as the portal's own page does: the form is read again for the section of each
 * field, the slot is held (reversible), then confirmed (irreversible). A confirmation that fails
 * releases the hold, so the slot doesn't stay blocked for half an hour. The SDK renews the guest
 * token and waits out the portal's 12 s anti-automation pause by itself: a booking can take that
 * long.
 *
 * @throws BookingRefused Before any write the portal can't take, or when it returned no code.
 * @throws ConfirmationFailed When the slot was held but not confirmed.
 * @throws What the portal or the network threw otherwise.
 */
export function bookAppointment(
	planning: EasyStaffPlanningApi,
	request: BookingRequest,
	onStep: (step: BookingStep) => void = () => {}
): Promise<Reservation> {
	const span = telemetry.start('appointment_book');
	return book(planning, request, onStep).then(
		(reservation) => {
			span.stop('ok');
			return reservation;
		},
		(error: unknown) => {
			// The portal's refusals are its answer; a failed confirmation fails as its cause did.
			if (error instanceof BookingRefused) span.stop('rejected');
			else span.fail(error instanceof ConfirmationFailed ? error.cause : error);
			throw error;
		}
	);
}

/** {@link bookAppointment}'s steps, untimed. */
async function book(
	planning: EasyStaffPlanningApi,
	request: BookingRequest,
	onStep: (step: BookingStep) => void
): Promise<Reservation> {
	const email = request.email.trim();
	if (email === '') throw new BookingRefused('email');

	onStep('checking');
	const [fields, portal] = await Promise.all([
		planning.portals.getServiceForm(request.service.id),
		planning.portals.getPortal()
	]);
	if (portal.settings?.general?.captchaRequired === true) throw new BookingRefused('captcha');

	onStep('holding');
	const start = romeInstant({ date: request.date, minutes: request.slot.start });
	const startSeconds = Math.round(start / 1000);
	const sections = sectionValues(fields, request.values);
	const result = await planning.reservations.createReservation({
		reservationNumber: 0,
		portalCode: PORTAL_CODE,
		startTimeEpochSeconds: startSeconds,
		endTimeEpochSeconds: startSeconds + request.offering.durationSeconds,
		durationSeconds: request.offering.durationSeconds,
		serviceId: request.service.id,
		areaId: request.offering.areaId,
		primaryValue: email,
		userFields: sections.user,
		serviceFields: sections.service,
		backofficeFields: sections.backoffice,
		resourceId: null,
		recaptchaToken: null,
		timeZone: TIME_ZONE
	});
	const code = blankToNull(result.reservationCode);
	// Without a code the booking could never be shown or cancelled: the hold is left to expire.
	if (code === null) throw new BookingRefused('no_code');

	const entryId = entryIdOf(result.entry);
	if (entryId !== null) {
		onStep('confirming');
		try {
			const { success } = await planning.reservations.confirmReservation(entryId);
			// What it means isn't documented: surely not a booking to show, nor surely a refusal.
			if (!success) throw new Error('A confirmation answered without success');
		} catch (error) {
			const released = await planning.reservations
				.deleteReservation(code, { force: true }, email)
				.then(
					({ success }) => success,
					// A forced release is for a booking never confirmed: not found, this one may have been.
					(gone: unknown) => isUnconfirmed(error) && toDataError(gone).kind === 'not_found'
				);
			throw new ConfirmationFailed(error, released);
		}
	}
	return reservationFrom({ ...request, email }, result, code, start, Date.now());
}

/** The portal answered, and said no: to the time, the desk or a booking limit. */
export function isRefusal(error: unknown): boolean {
	const kind = toDataError(error).kind;
	return kind === 'rejected' || kind === 'forbidden' || kind === 'not_found';
}

/** The confirmation surely didn't go through: the portal said no, or it was never sent. */
function isUnconfirmed(cause: unknown): boolean {
	const error = toDataError(cause);
	// 408 and 499 only say that nobody waited longer.
	if (error.kind === 'rejected') return error.status !== 408 && error.status !== 499;
	return wasUnsent(cause) || isRefusal(cause) || error.kind === 'auth' || error.kind === 'relay';
}

/** What a failed booking leaves the student with, for the page to tell. */
export interface FailureOutcome {
	/** Why it failed: the error, or what the portal threw while confirming. */
	cause: unknown;
	/** Someone else has the time: say that rather than the cause. */
	taken: boolean;
	/** What became of the slot; `unclear` when the appointment may be confirmed after all. */
	note: 'released' | 'held' | 'pick_another' | 'unclear' | null;
	/** Booking the same time again may work. */
	retry: boolean;
}

/**
 * Reads a failure against the day reloaded after it. A time still free may be booked again; one
 * gone would fail again, so another must be picked. A hold the portal kept makes the time look
 * taken too, by this very booking, and is said so rather than blamed on someone else. When neither
 * the confirmation nor the release was answered there may be an appointment: it isn't booked again.
 */
export function failureOutcome(error: unknown, stillFree: boolean): FailureOutcome {
	const confirmation = error instanceof ConfirmationFailed ? error : undefined;
	const cause = confirmation ? confirmation.cause : error;
	const held = confirmation !== undefined && !confirmation.released;
	if (held && !isUnconfirmed(cause)) return { cause, taken: false, note: 'unclear', retry: false };
	if (stillFree) {
		const note = confirmation ? (held ? 'held' : 'released') : null;
		return { cause, taken: false, note, retry: true };
	}
	const refusedTime = error instanceof BookingRefused && error.reason === 'slot';
	return {
		cause,
		taken: !held && (refusedTime || isRefusal(cause)),
		note: held ? 'held' : 'pick_another',
		retry: false
	};
}

/** Cancels a booking at the portal; one it no longer knows is as good as cancelled. */
export function cancelAppointment(
	planning: EasyStaffPlanningApi,
	reservation: Pick<Reservation, 'code' | 'email'>
): Promise<void> {
	return telemetry.trace('appointment_cancel', async () => {
		try {
			await planning.reservations.deleteReservation(
				reservation.code,
				{ force: null },
				reservation.email
			);
		} catch (error) {
			if (toDataError(error).kind !== 'not_found') throw error;
		}
	});
}
