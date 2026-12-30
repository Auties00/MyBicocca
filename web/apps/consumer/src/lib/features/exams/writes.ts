import type {
	Esse3ExamSessionEnrollment,
	Esse3ExamSessionTranscript
} from '@mybicocca/data-api/esse3';
import { errorMessage } from '#lib/data/errorMessage.ts';
import { DataFailure, toDataError } from '#lib/data/errors.ts';
import { mutate, setQueryData } from '#lib/data/query.svelte.ts';
import { SendOnce, SentAlreadyError, type Sent } from '#lib/data/sendOnce.ts';
import type { CareerScope } from '#lib/data/session.svelte.ts';
import { sendAndCheck, UnclearWrite } from '#lib/data/unclear.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Booking, CallKey, ExamCall } from './model.ts';
import { outcomes } from './outcomes.svelte.ts';
import { bookingsQuery, examCallsQuery, writeInvalidations } from './queries.ts';

const sameCall = (
	row: Pick<Esse3ExamSessionEnrollment, 'courseOfStudyId' | 'activityId' | 'callId'>,
	key: CallKey
) =>
	row.courseOfStudyId === key.courseOfStudyId &&
	row.activityId === key.activityId &&
	row.callId === key.callId;

/** A booking as it is told of while nobody knows whether Esse3 has it. */
export interface ExamSent {
	careerId: number;
	key: CallKey;
	title: string;
	date: Date | null;
	timed: boolean;
}

/** One booking at a time, kept until what became of it is known, for every tab and after a reload. */
export const examBookings = new SendOnce<ExamSent>('exam-booking');

const DAY_MS = 86_400_000;

/** Whether the bookings of the career, as they were at `loadedAt`, show the one sent. */
export const isShown = (
	{ what, at }: Sent<ExamSent>,
	careerId: number,
	rows: readonly Esse3ExamSessionEnrollment[],
	loadedAt: number
): boolean =>
	loadedAt > at && careerId === what.careerId && rows.some((row) => sameCall(row, what.key));

/**
 * Books `call` for its record-book row, though those in `told` were never answered. Esse3 answers with no body: the call is recorded as booked
 * for the page to report, and leaves the bookable ones at once; the booking itself shows up when
 * the lists reload.
 *
 * @throws UnclearWrite When the answer is lost and the bookings, read anew, don't show it.
 * @throws SentAlreadyError When one is under way, or one not in `told` was never answered: it wasn't sent.
 * @throws DataFailure When Esse3 refuses or can't be reached.
 */
export async function bookCall(
	scope: CareerScope,
	call: ExamCall,
	note: string,
	told: readonly Sent<ExamSent>[] = []
): Promise<void> {
	const { key, activityChoiceId, title, date, timed } = call;
	if (activityChoiceId === null) throw new DataFailure({ kind: 'unknown', detail: 'No adsceId' });
	const book = () =>
		mutate(
			() =>
				scope.api.esse3.examsCalendar.postExamCallEnrolledList(
					key.courseOfStudyId,
					key.activityId,
					key.callId,
					{
						activityChoiceId,
						studentNote: note.trim() || null,
						studentEnrollmentType: null,
						callLogId: null,
						tagCode: null,
						actorCode: null,
						examType: null,
						compensatoryMeasures: []
					}
				),
			{ invalidate: writeInvalidations(scope, key), name: 'exam_book' }
		);
	// Past the cache, whose load may have begun before the write.
	const booked = async () => (await bookingsQuery(scope).load()).some((row) => sameCall(row, key));
	await examBookings.send(
		scope.account.id,
		{
			what: { careerId: scope.career.id, key, title, date, timed },
			// The day after the exam, as the shift may be later than the call.
			until: Math.max(Date.now(), (date ?? call.closesAt)?.getTime() ?? 0) + DAY_MS,
			told
		},
		() => sendAndCheck(book, booked),
		{ answered: () => true, refused: (error) => !(error instanceof UnclearWrite) }
	);
	outcomes.markBooked(scope, call);
	setQueryData<Esse3ExamSessionTranscript[]>(examCallsQuery(scope).key, (rows = []) =>
		rows.filter((row) => !sameCall(row, key))
	);
}

/**
 * Cancels `booking`: it is recorded as cancelled for the page to report, and leaves the bookings
 * at once.
 *
 * @throws UnclearWrite When the answer is lost and what Esse3 holds, read anew, doesn't tell.
 * @throws DataFailure When Esse3 refuses or can't be reached.
 */
export async function cancelBooking(scope: CareerScope, booking: Booking): Promise<void> {
	const { key, studentId } = booking;
	if (studentId === null) throw new DataFailure({ kind: 'unknown', detail: 'No stuId' });
	const list = bookingsQuery(scope);
	await sendAndCheck(
		() =>
			mutate(
				() =>
					scope.api.esse3.examsCalendar.deleteExamCallEnrolledList(
						key.courseOfStudyId,
						key.activityId,
						key.callId,
						studentId
					),
				{ invalidate: writeInvalidations(scope, key), name: 'exam_cancel' }
			),
		async () => isGone(scope, key, await list.load())
	);
	outcomes.markCancelled(scope, booking);
	setQueryData<Esse3ExamSessionEnrollment[]>(list.key, (rows = []) =>
		rows.filter((row) => !sameCall(row, key))
	);
}

/**
 * Whether `rows`, the career's bookings read since, say that the one of `key` was cancelled. A list with
 * nothing at all in it may be a fault of Esse3's: then it was if its call can be booked again.
 */
export async function isGone(
	scope: CareerScope,
	key: CallKey,
	rows: readonly Esse3ExamSessionEnrollment[]
): Promise<boolean> {
	if (rows.length > 0) return !rows.some((row) => sameCall(row, key));
	return (await examCallsQuery(scope).load()).some((row) => sameCall(row, key));
}

/**
 * The reason Esse3 gave for refusing a write ("È necessario compilare il questionario…"), in its
 * own Italian words: business refusals come as 4xx with a `retErrMsg`.
 */
export function refusalReason(error: unknown): string | undefined {
	if (error instanceof UnclearWrite) return undefined;
	const failure = toDataError(error);
	if (failure.kind !== 'rejected' && failure.kind !== 'forbidden') return undefined;
	return failure.service === 'esse3' && failure.message ? failure.message : undefined;
}

/** What to tell the user about a failed booking or cancellation. */
export function writeFailure(error: unknown): string {
	if (error instanceof UnclearWrite || error instanceof SentAlreadyError) return m.exams_unclear();
	const reason = refusalReason(error);
	return reason ? m.exams_refused({ reason }) : errorMessage(toDataError(error));
}

/** Esse3 gates some bookings on the teaching questionnaire, and says so in its refusal. */
export function mentionsQuestionnaire(error: unknown): boolean {
	return /questionari/i.test(refusalReason(error) ?? '');
}
