import { describe, expect, it } from 'vitest';
import type { MoodleCourseModule, MoodleQuiz } from '@mybicocca/data-api/elearning';
import { m } from '#lib/paraglide/messages.js';
import { closingLabel, quizStatus } from './format.ts';

const NOW = new Date(2026, 9, 27, 10);
const seconds = (date: Date) => Math.floor(date.getTime() / 1000);

/** A quiz that closes in a day, takes half an hour and has one attempt; `done` by the student or not. */
const item = (done: boolean, overrides: Partial<MoodleQuiz> = {}) => ({
	quiz: {
		id: 1,
		name: 'Quiz',
		timeOpen: 0,
		timeClose: seconds(new Date(2026, 9, 28, 9)),
		timeLimit: 1800,
		attempts: 1,
		hasQuestions: 1,
		...overrides
	} as MoodleQuiz,
	module: { id: 1, modName: 'quiz', completionData: { state: done ? 1 : 0 } } as MoodleCourseModule
});
const texts = (parts: { text: string }[]) => parts.map((part) => part.text);

describe('quizStatus', () => {
	it('says when an open quiz closes, how long it takes and that there is one attempt', () => {
		const parts = quizStatus(item(false), NOW);
		expect(parts).toHaveLength(4);
		expect(parts[1]?.tone).toBe('warning');
		expect(texts(parts)).toEqual(
			expect.arrayContaining([
				m.quiz_state_available(),
				m.quiz_minutes_short({ count: 30 }),
				m.quiz_single_attempt()
			])
		);
	});

	it('says of a completed quiz only when it closes: it may have been opened, not taken', () => {
		const at = new Date(2026, 9, 28, 9);
		expect(quizStatus(item(true), NOW)).toEqual([
			{ text: m.quiz_state_completed() },
			{ text: closingLabel(at, NOW) }
		]);
		expect(texts(quizStatus(item(true, { timeClose: 0 }), NOW))).toEqual([
			m.quiz_state_completed()
		]);
	});

	it('marks a closed quiz as missed only if it was not done', () => {
		const closed = { timeClose: seconds(new Date(2026, 9, 20)) };
		expect(quizStatus(item(false, closed), NOW)[0]?.tone).toBe('danger');
		expect(quizStatus(item(true, closed), NOW)[0]?.tone).toBeUndefined();
	});
});
