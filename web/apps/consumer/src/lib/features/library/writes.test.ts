import {
	AffluencesError,
	createAffluencesApi,
	type AffluencesReservationResult
} from '@mybicocca/data-api/affluences';
import { ApiFailure } from '@mybicocca/data-api/runtime';
import { describe, expect, it, vi } from 'vitest';
import { beforeSent, NetworkError, RelayError } from '#lib/api/errors.ts';
import { DataFailure, toDataError } from '#lib/data/errors.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { libraryLinks, type LibraryLink } from './account.svelte.ts';
import { asksPhone, bookSeat, bookingFailure, bookingOutcome, linkFailure } from './writes.ts';

vi.mock('#lib/data/query.svelte.ts', async (original) => ({
	...(await original<object>()),
	mutate: async (write: () => Promise<unknown>) => {
		try {
			return await write();
		} catch (error) {
			throw new DataFailure(toDataError(error), { cause: error });
		}
	}
}));
vi.mock('./queries.ts', () => ({ reservationWrites: () => [] }));

const EMAIL = 'm.rossi@campus.unimib.it';

const answer = (overrides: Partial<AffluencesReservationResult> = {}) =>
	({
		reservationId: 9,
		authToken: null,
		userValidation: null,
		ticketPayload: null,
		personCount: 1,
		email: null,
		success: null,
		successMessage: null,
		reservationToken: null,
		cancellationToken: null,
		...overrides
	}) satisfies AffluencesReservationResult;

const refused = (status: number, code: string) =>
	new DataFailure(toDataError(new AffluencesError(new ApiFailure(status, code, code))));

describe('bookingOutcome', () => {
	const awaiting = { state: 'awaiting', email: EMAIL, linked: false };

	it('awaits the email when the flag or the result asks for it, whatever the other says', () => {
		for (const asks of [
			answer({ userValidation: true }),
			answer({ success: 'reservation_confirm_request_send' }),
			answer({ userValidation: false, success: 'reservation_confirm_request_send' }),
			answer({ userValidation: true, success: 'reservation_confirmed_send' })
		]) {
			expect(bookingOutcome(asks, EMAIL, false)).toEqual(awaiting);
			expect(bookingOutcome(asks, EMAIL, true)).toEqual({ ...awaiting, linked: true });
		}
	});

	it('takes the seat as booked when the result says so, or with a link when it has an id', () => {
		const booked = { state: 'booked', id: 9 };
		expect(bookingOutcome(answer({ success: 'reservation_confirmed_send' }), EMAIL, false)).toEqual(
			booked
		);
		expect(bookingOutcome(answer({ userValidation: false }), EMAIL, true)).toEqual(booked);
		expect(bookingOutcome(answer(), EMAIL, true)).toEqual(booked);
	});

	it('never says a seat booked without a link is booked when the answer does not', () => {
		for (const unknown of [
			answer(),
			answer({ reservationId: null }),
			answer({ userValidation: false }),
			answer({ reservationToken: 'A7K2', cancellationToken: 'c' }),
			answer({ authToken: 't', successMessage: 'Prenotazione confermata' }),
			answer({ userValidation: false, success: 'something_new', reservationToken: 'A7K2' })
		]) {
			expect(bookingOutcome(unknown, EMAIL, false)).toEqual({
				state: 'unclear',
				email: EMAIL,
				linked: false
			});
		}
	});

	it('never says a seat booked with a link is booked when the answer has neither', () => {
		for (const unknown of [
			answer({ reservationId: null }),
			answer({ reservationId: null, success: 'something_new' }),
			answer({ success: 'something_new' }),
			answer({ success: 'reservation_refused', reservationToken: 'A7K2' }),
			answer({ reservationId: null, userValidation: false, reservationToken: 'A7K2' })
		]) {
			expect(bookingOutcome(unknown, EMAIL, true)).toEqual({
				state: 'unclear',
				email: EMAIL,
				linked: true
			});
		}
	});

	it('names the address Affluences wrote to', () => {
		expect(
			bookingOutcome(answer({ userValidation: true, email: 'other@unimib.it' }), EMAIL, false)
		).toEqual({ state: 'awaiting', email: 'other@unimib.it', linked: false });
	});
});

describe('bookSeat', () => {
	const createReservation = vi.fn<(...args: unknown[]) => Promise<AffluencesReservationResult>>(
		async () => answer({ userValidation: false })
	);
	const scope = {
		account: { id: 'a', username: EMAIL },
		api: { affluences: { reservations: { createReservation } } }
	} as unknown as SessionScope;
	const request = {
		siteId: 's',
		seatId: 518_001,
		day: '2026-10-28',
		start: 600,
		duration: 120,
		note: 'Rossi Marco',
		phone: null
	};

	it('books with the linked email and its token', async () => {
		const auth = { token: 't' };
		await bookSeat(
			scope,
			{ email: 'linked@unimib.it', auth, expired: false } as unknown as LibraryLink,
			request
		);
		const [seat, body, options] = createReservation.mock.lastCall!;
		expect(seat).toBe(518_001);
		expect(body).toMatchObject({
			email: 'linked@unimib.it',
			note: 'Rossi Marco',
			personCount: 1,
			userPhone: null
		});
		expect(options).toEqual({ auth });
	});

	it('books with the university’s email and no token without a link', async () => {
		await bookSeat(
			scope,
			{ email: 'old@unimib.it', auth: undefined, expired: true },
			{ ...request, phone: '+39 333 1234567' }
		);
		const [, body, options] = createReservation.mock.lastCall!;
		expect(body).toMatchObject({ email: EMAIL, userPhone: '+39 333 1234567' });
		expect(options).toEqual({ auth: undefined });
	});

	it('tells a booking without a link apart from one Affluences says nothing clear about', async () => {
		const unlinked = { email: null, auth: undefined, expired: false } as unknown as LibraryLink;
		createReservation.mockResolvedValueOnce(answer({ reservationId: 9, reservationToken: 'A7K2' }));
		expect(await bookSeat(scope, unlinked, request)).toEqual({
			state: 'unclear',
			email: EMAIL,
			linked: false
		});
	});

	describe('through the client, one request each', () => {
		const json =
			(body: unknown, status = 200) =>
			() =>
				new Response(JSON.stringify(body), {
					status,
					headers: { 'content-type': 'application/json' }
				});
		const fails = (error: Error) => () => {
			throw error;
		};
		const auth = { apply: () => undefined, headers: () => [] };
		const links = {
			linked: { email: EMAIL, auth, expired: false } as unknown as LibraryLink,
			unlinked: { email: null, auth: undefined, expired: false } satisfies LibraryLink
		};

		async function book(link: LibraryLink, answers: () => Response) {
			const fetch = vi.fn(async () => answers());
			const affluences = createAffluencesApi({ fetch: fetch as never });
			const real = { account: { id: 'a', username: EMAIL }, api: { affluences } };
			try {
				return await bookSeat(real as unknown as SessionScope, link, request);
			} finally {
				expect(fetch).toHaveBeenCalledOnce();
			}
		}

		/* The seat may be booked: neither booked nor failed. */
		it.each<[string, () => Response]>([
			['nothing in it', json({})],
			['a word not known', json({ success: 'something_new' })],
			['an error with status 200', json({ error: 'resource_not_available' })],
			['a list', json([])],
			['a page', () => new Response('<html>')],
			['a cut answer', () => new Response('{"reservation_id": 9, "succ')],
			['an empty answer', () => new Response('')],
			['a server error', json({}, 502)],
			['status 408', json({}, 408)],
			['no answer in time', fails(new DOMException('late', 'TimeoutError'))],
			['a connection lost', fails(new NetworkError('lost'))],
			['a device gone offline', fails(new NetworkError('lost', { offline: true }))],
			['no answer to the relay', fails(new RelayError('upstream_timeout', 504, 'late'))],
			['a bug', fails(new Error('?'))]
		])('does not tell after %s', async (_, answers) => {
			for (const [name, link] of Object.entries(links)) {
				expect(await book(link, answers)).toEqual({
					state: 'unclear',
					email: EMAIL,
					linked: name === 'linked'
				});
			}
		});

		it('fails, not booked, when it never left', async () => {
			const never = beforeSent(new NetworkError('Offline', { offline: true }));
			for (const link of Object.values(links)) {
				await expect(book(link, fails(never))).rejects.toMatchObject({
					error: { kind: 'offline' }
				});
			}
		});

		it('fails for now, not booked, when the link’s token is refused and nobody can tell why', async () => {
			for (const check of [
				() => Promise.resolve('unclear' as const),
				() => Promise.reject(new Error('storage'))
			]) {
				vi.spyOn(libraryLinks, 'checkToken').mockImplementation(check);
				const refusal = book(links.linked, json({ error: 'unauthorized' }, 401)).catch(toDataError);
				expect(await refusal).toMatchObject({ kind: 'unavailable', status: 401 });
			}
		});

		it('fails when Affluences says no', async () => {
			for (const link of Object.values(links)) {
				for (const [status, error, kind] of [
					[400, 'resource_not_available', 'rejected'],
					[404, AffluencesError.NotFound, 'not_found'],
					[401, 'unauthorized', 'auth'],
					[403, 'forbidden', 'forbidden']
				] as const) {
					vi.spyOn(libraryLinks, 'checkToken').mockResolvedValue('ended');
					const refusal = await book(link, json({ error }, status)).catch(toDataError);
					expect(refusal).toMatchObject({ kind });
				}
			}
		});

		it('is booked when Affluences says so', async () => {
			const confirmed = { reservation_id: 9, success: 'reservation_confirmed_send' };
			for (const link of Object.values(links))
				expect(await book(link, json(confirmed))).toEqual({ state: 'booked', id: 9 });
			expect(await book(links.linked, json({ reservation_id: 9 }))).toEqual({
				state: 'booked',
				id: 9
			});
		});
	});
});

describe('what a refusal says', () => {
	it('asks for the phone number, or names the email the zone refuses', () => {
		const phone = refused(400, AffluencesError.PhoneRequired);
		expect(asksPhone(phone)).toBe(true);
		expect(bookingFailure(phone, EMAIL)).toContain('numero di telefono');
		const email = refused(400, AffluencesError.EmailRequirementsDoNotMatch);
		expect(asksPhone(email)).toBe(false);
		expect(bookingFailure(email, EMAIL)).toContain(EMAIL);
	});

	it('tells an address without bookings from one still to confirm', () => {
		const none = refused(404, AffluencesError.NotFound);
		expect(linkFailure(none, EMAIL).title).toBe('Nessuna prenotazione per questo indirizzo');
		expect(linkFailure(none, EMAIL, true).title).toBe('Prenotazione non ancora confermata');
		expect(linkFailure(refused(429, 'slow_down'), EMAIL).title).toBe('Troppi tentativi');
		expect(linkFailure(refused(500, 'broken'), EMAIL).title).toBe(
			'Non è stato possibile inviare il link.'
		);
	});
});
