import { createEsse3Api, Esse3Error } from '@mybicocca/data-api/esse3';
import { ApiFailure } from '@mybicocca/data-api/runtime';
import { describe, expect, it, vi } from 'vitest';
import { createFetch } from '#lib/api/transport.ts';
import { DataFailure, toDataError } from '#lib/data/errors.ts';
import { cache } from '#lib/data/query.svelte.ts';
import type { CareerScope } from '#lib/data/session.svelte.ts';
import { UnclearWrite } from '#lib/data/unclear.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Booking, ExamCall } from './model.ts';
import { outcomes } from './outcomes.svelte.ts';
import { bookingsQuery, examCallsQuery } from './queries.ts';
import {
	bookCall,
	cancelBooking,
	mentionsQuestionnaire,
	refusalReason,
	writeFailure
} from './writes.ts';

const esse3 = (status: number, message: string, code?: string) =>
	new Esse3Error(new ApiFailure(status, code, message, message));

/* How `mutate` hands a failed write to the page. */
const failed = (error: unknown) => new DataFailure(toDataError(error), { cause: error });

describe('refusalReason', () => {
	it('keeps Esse3’s own words for a business refusal', () => {
		const error = failed(esse3(422, "Le iscrizioni all'appello non sono aperte.", '-1'));
		expect(refusalReason(error)).toBe("Le iscrizioni all'appello non sono aperte.");
	});

	it('has nothing to say for outages, expired sessions or bare statuses', () => {
		expect(refusalReason(failed(esse3(503, 'Servizio non disponibile')))).toBeUndefined();
		expect(refusalReason(failed(esse3(401, 'Unauthorized')))).toBeUndefined();
		expect(
			refusalReason(
				failed(new Esse3Error(new ApiFailure(422, undefined, 'Request failed with status 422')))
			)
		).toBeUndefined();
		expect(refusalReason(failed(new TypeError('Failed to fetch')))).toBeUndefined();
	});

	it('has none for an answer that only says nobody waited longer, whatever its words', () => {
		const { error } = failed(esse3(408, 'Tempo scaduto'));
		expect(refusalReason(new UnclearWrite(error))).toBeUndefined();
	});

	it('spots a refusal that asks for the teaching questionnaire', () => {
		const error = failed(
			esse3(422, 'Per prenotarsi è necessario compilare il questionario di valutazione.')
		);
		expect(mentionsQuestionnaire(error)).toBe(true);
		expect(mentionsQuestionnaire(failed(esse3(422, 'Appello chiuso.')))).toBe(false);
	});
});

/* The answer never came: the booking may have gone through, and only the lists can tell. */
describe('a write whose answer is lost', () => {
	const key = { courseOfStudyId: 1, activityId: 2, callId: 3 };
	const call = { key, activityChoiceId: 4 } as ExamCall;
	const booking = { key, studentId: 5 } as Booking;

	it.each([
		['a booking', (scope: CareerScope) => bookCall(scope, call, '')],
		['a cancelling', (scope: CareerScope) => cancelBooking(scope, booking)]
	])('%s goes out once, then both lists load again', async (name, write) => {
		const lost = vi.fn().mockRejectedValue(new DOMException('timed out', 'TimeoutError'));
		// What each write would leave behind isn't there: Esse3 doesn't show that it was done.
		const bookings = vi.fn().mockResolvedValue(name === 'a booking' ? [] : [key]);
		const calls = vi.fn().mockResolvedValue([]);
		const loads = () => [bookings.mock.calls.length, calls.mock.calls.length];
		const scope = {
			account: { id: name },
			career: { id: 1, enrollmentTraitId: 1 },
			api: {
				esse3: {
					examsCalendar: { postExamCallEnrolledList: lost, deleteExamCallEnrolledList: lost },
					transcript: { getBookingsByMatId: bookings, getRecordBookExamCalls: calls }
				}
			}
		} as unknown as CareerScope;
		const stops = [bookingsQuery(scope), examCallsQuery(scope)].map((list) =>
			cache.observe<unknown>(list.key, list.load, { staleMs: 60_000 }, () => {})
		);
		await vi.waitFor(() => expect(loads()).toEqual([1, 1]));

		await expect(write(scope)).rejects.toMatchObject({ error: { kind: 'timeout' } });

		expect(lost).toHaveBeenCalledTimes(1);
		// The bookings once more: read past the cache to see whether it was done.
		await vi.waitFor(() => expect(loads()).toEqual([3, 2]));
		for (const stop of stops) stop();
	});

	const lostAnswers = [
		['a timeout', new DOMException('timed out', 'TimeoutError')],
		['a lost connection', new TypeError('Failed to fetch')],
		['a 503', esse3(503, 'Servizio non disponibile')],
		['a 408', esse3(408, 'Request Timeout')]
	] as const;

	function scopeOf(
		id: string,
		write: () => Promise<unknown>,
		bookings: () => Promise<unknown>,
		calls: () => Promise<unknown> = async () => []
	) {
		return {
			account: { id },
			career: { id: 1, enrollmentTraitId: 1 },
			api: {
				esse3: {
					examsCalendar: { postExamCallEnrolledList: write, deleteExamCallEnrolledList: write },
					transcript: { getBookingsByMatId: bookings, getRecordBookExamCalls: calls }
				}
			}
		} as unknown as CareerScope;
	}

	it.each(lostAnswers)('%s: a booking Esse3 shows was made', async (what, error) => {
		const bookings = vi.fn().mockResolvedValue([key]);
		const scope = scopeOf(`booked/${what}`, () => Promise.reject(error), bookings);
		await bookCall(scope, { ...call, slug: '1-2-3' }, '');
		expect(bookings).toHaveBeenCalledTimes(1);
		expect(outcomes.booked(scope, '1-2-3')).toBeDefined();
	});

	it.each(lostAnswers)('%s: a booking Esse3 no longer shows was cancelled', async (what, error) => {
		const scope = scopeOf(
			`cancelled/${what}`,
			() => Promise.reject(error),
			async () => [{ ...key, callId: 9 }]
		);
		await cancelBooking(scope, { ...booking, slug: '1-2-3' });
		expect(outcomes.cancelled(scope, '1-2-3')).toBeDefined();
	});

	it.each([
		['of every other booking too', [key, { ...key, callId: 9 }]],
		['of the only booking', [key]]
	])(
		'a list emptied %s says that it was cancelled only if the call can be booked again',
		async (what, before) => {
			const refuse = () => Promise.reject(new DOMException('timed out', 'TimeoutError'));
			const calls = vi.fn();
			const scope = scopeOf(`emptied ${what}`, refuse, async () => [], calls);
			for (const bookable of [[], [{ ...key, callId: 9 }], new TypeError('Failed to fetch')]) {
				cache.set(bookingsQuery(scope).key, () => before);
				if (bookable instanceof Error) calls.mockRejectedValue(bookable);
				else calls.mockResolvedValue(bookable);
				await expect(cancelBooking(scope, booking)).rejects.toBeInstanceOf(UnclearWrite);
			}
			calls.mockResolvedValue([key]);
			await cancelBooking(scope, booking);
		}
	);

	it.each(lostAnswers)('%s: nobody knows, and the student is told so', async (what, error) => {
		const refuse = () => Promise.reject(error);
		for (const [id, bookings] of [
			['not there', async () => []],
			['not to be read', refuse]
		] as const) {
			const scope = scopeOf(`${id}/${what}`, refuse, bookings);
			const failure = await bookCall(scope, call, '').catch((thrown: unknown) => thrown);
			expect(failure).toBeInstanceOf(UnclearWrite);
			expect(writeFailure(failure)).toBe(m.exams_unclear());
			expect(outcomes.booked(scope, call.slug)).toBeUndefined();
		}
	});

	it('nobody knows, and the student was not told: no other booking goes out, of this call or another', async () => {
		const write = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
		const scope = scopeOf('once', write, async () => []);
		await expect(bookCall(scope, call, '')).rejects.toBeInstanceOf(UnclearWrite);
		const other = { ...call, key: { ...key, callId: 9 } };
		for (const next of [call, other]) {
			const failure = await bookCall(scope, next, '').catch((thrown: unknown) => thrown);
			expect(writeFailure(failure)).toBe(m.exams_unclear());
		}
		expect(write).toHaveBeenCalledOnce();
	});

	it('a refusal stays one, and the bookings are not asked', async () => {
		const bookings = vi.fn();
		const refused = () => Promise.reject(esse3(422, 'Appello chiuso.'));
		const failure = await bookCall(scopeOf('refused', refused, bookings), call, '').catch(
			(thrown: unknown) => thrown
		);
		expect(failure).not.toBeInstanceOf(UnclearWrite);
		expect(writeFailure(failure)).toBe(m.exams_refused({ reason: 'Appello chiuso.' }));
		expect(bookings).not.toHaveBeenCalled();
	});

	/* As the relay and the browser say it, with nothing between them and the page but the app's own code. */
	it.each(['upstream_timeout', 'already_sent', 'dropped'])('%s, from the wire', async (how) => {
		let written = 0;
		const send = async (_input: RequestInfo | URL, init?: RequestInit) => {
			if (init?.method === 'POST') written++;
			if (how === 'dropped') throw new TypeError('Failed to fetch');
			const status = how === 'already_sent' ? 409 : 504;
			return new Response('{}', { status, headers: { 'x-relay-error': how } });
		};
		const scope = {
			account: { id: `wire/${how}` },
			career: { id: 1, enrollmentTraitId: 2 },
			api: { esse3: createEsse3Api({ fetch: createFetch({ fetch: send as typeof fetch }) }) }
		} as unknown as CareerScope;
		const failure = await bookCall(scope, call, '').catch((thrown: unknown) => thrown);
		expect(writeFailure(failure)).toBe(m.exams_unclear());
		expect(written).toBe(1);
	});
});
