import type { AffluencesMyReservation } from '@mybicocca/data-api/affluences';
import { wasUnsent } from '#lib/api/errors.ts';
import { atMost } from '#lib/data/accountWrites.ts';
import { toDataError } from '#lib/data/errors.ts';
import { SendOnce, type Sent } from '#lib/data/sendOnce.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { romeInstant } from '#lib/format/rome.ts';
import type { LibraryLink } from './account.svelte.ts';
import { toReservation, type Reservation } from './model.ts';
import { bookSeat, refusedBooking, type BookingOutcome, type BookingRequest } from './writes.ts';

/** A booking as the page of its outcome shows it. */
export interface BookedSeat {
	library: string;
	place: string | null;
	zone: string;
	seat: string;
	/** On the library's wall clock. */
	start: Date;
	end: Date;
	duration: number;
	/** The address it was booked with, and whether that has its bookings linked. */
	email: string;
	linked: boolean;
}

export const bookings = new SendOnce<BookedSeat>('library-booking');

/**
 * Books a seat (bookSeat), one at a time in all tabs, though those in `told` were never answered.
 *
 * @throws DataFailure When Affluences refuses.
 * @throws SentAlreadyError When one is under way, or one not in `told` was never answered.
 */
export function bookOnce(
	scope: SessionScope,
	link: LibraryLink,
	request: BookingRequest,
	what: BookedSeat,
	told: readonly Sent<BookedSeat>[] = []
): Promise<BookingOutcome> {
	return bookings.send(
		scope.account.id,
		{ what, until: romeInstant(what.end), told },
		async () => {
			const outcome = await bookSeat(scope, link, request);
			return outcome.state === 'unclear' ? listed(scope, link, what, outcome) : outcome;
		},
		{
			answered: ({ state }) => state !== 'unclear',
			// A token refused on the way in: the booking was not looked at.
			refused: (error) => {
				const failure = toDataError(error);
				return (
					wasUnsent(error) ||
					refusedBooking(failure) ||
					(failure.kind === 'unavailable' && failure.status === 401)
				);
			}
		}
	);
}

/** How long the student waits for the list once a booking got no answer. */
const LIST_MS = 6_000;

/** An unclear outcome, unless the student's list has the seat: then it is booked. */
async function listed(
	scope: SessionScope,
	{ auth }: LibraryLink,
	what: BookedSeat,
	unclear: BookingOutcome
): Promise<BookingOutcome> {
	if (!auth) return unclear;
	const asking = scope.api.affluences.account.getMyReservations(auth).catch(() => undefined);
	const answer = await atMost(asking, LIST_MS);
	const list = (answer.ended && answer.value?.results) || [];
	const found = list.map(toReservation).find((own) => own && isSeat(own, what));
	return found ? { state: 'booked', id: found.id } : unclear;
}

const isSeatThen = (own: Reservation, what: BookedSeat) =>
	own.seatShort === what.seat && own.start.getTime() === what.start.getTime();

const isSeat = (own: Reservation, what: BookedSeat) =>
	isSeatThen(own, what) &&
	// Seats of two libraries may share a name.
	(!own.library || !what.library || own.library === what.library);

/** A seat Affluences booked is in the student's list well before this. */
const LISTED_MS = 2 * 60_000;

/**
 * Whether the student's list, as it was at `loadedAt`, tells what became of a booking that got no answer:
 * the seat is there at that time, or long after it was sent it is not. One made without a link isn't in
 * the list before the student confirms it, so that it is missing says nothing; nor does it in an empty
 * list, which an answer without one reads as, too, or in the list of `email`, if it was made with another.
 * The seat under another library's name is neither: the list may name the library in its own way.
 */
export function isSettled(
	{ what, at }: Sent<BookedSeat>,
	list: readonly AffluencesMyReservation[],
	loadedAt: number,
	email: string | null = what.email
): boolean {
	if (loadedAt <= at || email?.toLowerCase() !== what.email.toLowerCase()) return false;
	const own = list.map(toReservation).filter((one) => one !== null && one !== undefined);
	if (own.some((one) => isSeat(one, what))) return true;
	const missing = list.length > 0 && !own.some((one) => isSeatThen(one, what));
	return what.linked && missing && loadedAt - at >= LISTED_MS;
}
