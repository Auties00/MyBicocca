import { describe, expect, it } from 'vitest';
import { DataFailure, type DataError } from '#lib/data/errors.ts';
import { m } from '#lib/paraglide/messages.js';
import type { SubmitResult } from './attempt.svelte.ts';
import { AttemptEnding } from './ending.svelte.ts';
import { quizErrorMessage } from './format.ts';

const unavailable: DataError = { kind: 'unavailable', service: 'moodle', status: 503 };
const closedElsewhere: DataError = {
	kind: 'rejected',
	service: 'moodle',
	status: 200,
	code: 'attemptalreadyclosed',
	message: ''
};

/** An ending whose submissions (`true`: left to Moodle's clock) answer `results` in turn. */
function ending(...results: SubmitResult[]) {
	const calls = { submits: [] as boolean[], interrupts: 0, goesOn: 0, leaves: [] as string[] };
	const next = async (handedIn: boolean) => {
		calls.submits.push(handedIn);
		return results.shift() ?? ({ ok: true, overdue: false } as const);
	};
	const subject = new AttemptEnding({
		submit: () => next(false),
		handIn: () => next(true),
		goesOn: () => calls.goesOn++,
		interrupt: () => calls.interrupts++,
		leave: (to) => calls.leaves.push(to)
	});
	return { subject, calls };
}

describe('AttemptEnding', () => {
	it('submits at time-up over whatever is open, once, and leads to the review', async () => {
		const { subject, calls } = ending({ ok: true, overdue: false });
		await subject.expire();
		await subject.expire();
		expect(calls).toMatchObject({ submits: [true], interrupts: 1, leaves: ['review'] });
		expect(subject.finished).toBe(true);
	});

	it('waits for the submission when Moodle holds the attempt for its grace period', async () => {
		const { subject, calls } = ending({ ok: true, overdue: true });
		await subject.expire();
		expect(subject.overdue).toBe(true);
		expect(subject.timeUp).toBe(false);
		expect(calls.leaves).toEqual([]);
	});

	it('goes on when only the device says that time is up, and can run out again', async () => {
		const { subject, calls } = ending({ ok: true, overdue: false, running: true });
		await subject.expire();
		expect(calls.goesOn).toBe(1);
		expect(subject.timeUp).toBe(false);
		expect(subject.finished).toBe(false);
		expect(calls.leaves).toEqual([]);
		await subject.expire();
		expect(calls.goesOn).toBe(1);
		expect(calls.leaves).toEqual(['review']);
	});

	it('lets a failed time-up submission be retried, and takes an attempt closed elsewhere as submitted', async () => {
		const { subject, calls } = ending(
			{ ok: false, error: unavailable },
			{ ok: false, error: closedElsewhere }
		);
		await subject.expire();
		expect(subject.timeUpError).toBeTypeOf('string');
		expect(calls.leaves).toEqual([]);
		await subject.expire();
		expect(calls).toMatchObject({ submits: [true, true], interrupts: 2, leaves: ['review'] });
	});

	it('throws a refused overdue submission, for its confirmation to show', async () => {
		const { subject, calls } = ending({ ok: false, error: unavailable });
		await expect(subject.submitOverdue()).rejects.toBeInstanceOf(DataFailure);
		expect(calls.submits).toEqual([false]);
		expect(subject.finished).toBe(false);
	});
});

/*
 * mod_quiz_process_attempt, by Moodle's source (mod/quiz/classes/quiz_attempt.php, 4.5): past the grace period
 * the submission itself abandons the attempt and answers `{"state":"abandoned","warnings":[]}`. AttemptSession
 * passes any state but "finished" and "overdue" on as this failure.
 */
describe('an attempt whose time to be submitted has passed', () => {
	const answered = (state: string, code = 'notfinished'): DataError => ({
		kind: 'rejected',
		service: 'moodle',
		status: 200,
		code,
		message: state
	});

	it('is said not to be submitted, rather than to be tried again', () => {
		expect(quizErrorMessage(answered('abandoned'))).toBe(m.quiz_not_submitted());
		expect(quizErrorMessage(answered('inprogress'))).toBe(m.quiz_error_not_finished());
		expect(quizErrorMessage(answered('abandoned', 'stateoverdue'))).toBe(m.quiz_error_overdue());
		expect(quizErrorMessage(closedElsewhere)).toBe(m.quiz_error_closed());
		expect(quizErrorMessage(unavailable)).not.toBe(m.quiz_not_submitted());
	});
});
