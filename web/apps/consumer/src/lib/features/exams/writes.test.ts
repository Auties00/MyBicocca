import { Esse3Error } from '@mybicocca/data-api/esse3';
import { ApiFailure } from '@mybicocca/data-api/runtime';
import { describe, expect, it, vi } from 'vitest';
import { DataFailure, toDataError } from '#lib/data/errors.ts';
import { cache } from '#lib/data/query.svelte.ts';
import type { CareerScope } from '#lib/data/session.svelte.ts';
import type { Booking, ExamCall } from './model.ts';
import { bookingsQuery, examCallsQuery } from './queries.ts';
import { bookCall, cancelBooking, mentionsQuestionnaire, refusalReason } from './writes.ts';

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
		const bookings = vi.fn().mockResolvedValue([]);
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
		await vi.waitFor(() => expect(loads()).toEqual([2, 2]));
		for (const stop of stops) stop();
	});
});
