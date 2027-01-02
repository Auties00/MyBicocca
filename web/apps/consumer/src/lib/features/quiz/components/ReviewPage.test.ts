import { render } from 'svelte/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataError } from '#lib/data/errors.ts';
import { m } from '#lib/paraglide/messages.js';
import ReviewPage from './ReviewPage.svelte';

const page = vi.hoisted(() => ({ answers: [] as object[] }));
vi.mock('#lib/data/query.svelte.ts', async (original) => ({
	...(await original<object>()),
	query: () => page.answers.shift() ?? { status: 'pending' }
}));
vi.mock('#lib/features/course/course.svelte.ts', () => ({
	getCourse: () => ({ id: 5101, title: 'Algoritmi', language: 'it', slot: 1 })
}));

vi.mock('$app/navigation', () => ({ snapshot: () => undefined }));
vi.mock('$app/state', () => ({ page: { url: new URL('https://app.test/review') } }));

// The top bar's height is read from a document as this loads; no page chrome is drawn here.
vi.mock('#lib/ui/pageChrome.svelte.ts', () => ({ hasPageChrome: () => false, topbarHeight: 56 }));

// Parsing a question's HTML takes a document.
vi.mock('../questions.ts', async (original) => ({
	...(await original<object>()),
	parseQuestion: (question: object) => question
}));

const come = (data: object) => ({ status: 'success', data, refresh: () => undefined });
const failed = (error: DataError, data?: object) => ({ ...come(data!), status: 'error', error });
const quiz = { id: 7, name: 'Quiz 1', grade: 10, sumGrades: 10, courseModule: 70, hasFeedback: 0 };
const attempt = (state: string) => ({ id: 71, attempt: 1, state, sumGrades: null, preview: 0 });

/*
 * mod_quiz_get_attempt_review, by Moodle's source (mod/quiz/classes/external.php, 4.5): it takes finished
 * and abandoned attempts alike (`is_finished`), sends the attempt with its `state`, `sumgrades` null unless
 * it was submitted, and `grade` empty or "notyetgraded" while there is none.
 */
const review = (state: string, questions: object[] = []) =>
	come({ grade: null, attempt: attempt(state), questions, additionalData: [], warnings: [] });
/* `get_attempt_questions_data`: answered and not, as they were left where the attempt was never submitted. */
const answers = ['complete', 'todo'].map((state, index) => ({
	slot: index + 1,
	page: 0,
	number: String(index + 1),
	prompt: '',
	body: { kind: 'essay', name: null, value: '', html: false },
	fields: {},
	prefix: null,
	state,
	mark: null,
	maxMark: 1
}));
/* What it answers where the teacher's settings keep the review back, abandoned or not. */
const hidden = () =>
	failed({
		kind: 'rejected',
		service: 'moodle',
		status: 200,
		code: 'noreview',
		message: 'Non è possibile rivedere questo tentativo'
	});

const draw = (answer: object, listed?: string) => {
	page.answers = [
		come({ quizzes: [quiz] }),
		answer,
		listed === undefined ? { status: 'pending' } : come({ attempts: [attempt(listed)] })
	];
	return render(ReviewPage, { props: { quizId: 7, attemptId: 71 } }).body.replaceAll('&#39;', "'");
};

beforeEach(() => (page.answers = []));

describe('the review of an attempt never submitted', () => {
	it('says so in place of a grade, and where the teacher hides the review', () => {
		for (const body of [draw(review('abandoned'), 'abandoned'), draw(review('abandoned'))]) {
			expect(body).toContain(m.quiz_not_submitted());
			expect(body).not.toContain(m.quiz_not_graded_yet());
		}
		const kept = draw(hidden(), 'abandoned');
		expect(kept).toContain(m.quiz_not_submitted());
		expect(kept).not.toContain(m.quiz_error_no_review());
	});

	it('lets no answer of it wait for a grade', () => {
		const soFar = m.quiz_marks_so_far({ marks: '0', max: '2' });
		const submitted = draw(review('finished', answers), 'finished');
		expect(submitted).toContain(soFar);
		expect(submitted).toContain(m.quiz_verdict_pending());
		const never = draw(review('abandoned', answers), 'abandoned');
		expect(never).toContain(m.quiz_not_submitted());
		expect(never).not.toContain(soFar);
		expect(never.toLowerCase()).not.toContain(m.quiz_verdict_pending().toLowerCase());
	});

	it('says nothing of the kind of one submitted that waits for its grade', () => {
		for (const listed of ['finished', undefined]) {
			const body = draw(review('finished'), listed);
			expect(body).toContain(m.quiz_not_graded_yet());
			expect(body).not.toContain(m.quiz_not_submitted());
		}
	});

	it('nor of one the teacher hides the review of, submitted or not known', () => {
		for (const listed of ['finished', undefined]) {
			const body = draw(hidden(), listed);
			expect(body).toContain(m.quiz_error_no_review());
			expect(body).not.toContain(m.quiz_not_submitted());
		}
	});

	it('nor of one overdue that can still be submitted, or reopened by the teacher', () => {
		expect(draw(hidden(), 'overdue')).not.toContain(m.quiz_not_submitted());
		for (const listed of ['overdue', 'inprogress', 'finished']) {
			expect(draw(review('abandoned'), listed)).not.toContain(m.quiz_not_submitted());
		}
	});

	it('nor while E-Learning is not reached', () => {
		const outage: DataError = { kind: 'unavailable', service: 'moodle', status: 503 };
		for (const listed of [undefined, 'finished', 'overdue', 'abandoned']) {
			const body = draw(failed(outage), listed);
			expect(body).toContain(m.quiz_review_failed());
			expect(body).not.toContain(m.quiz_not_submitted());
		}
	});
});

describe('the review by what went wrong', () => {
	const of = (...states: string[]) =>
		draw(
			review(
				'finished',
				states.map((state, index) => ({ ...answers[0], slot: index + 1, state }))
			)
		);
	const folds = (body: string) =>
		[...body.matchAll(/<button[^>]*class="fold[^>]*aria-expanded="(\w+)"/g)].map(
			([, open]) => open
		);

	it('folds the questions answered right to their head, and no others', () => {
		const body = of('gradedright', 'gradedwrong', 'gradedright', 'needsgrading');
		expect(folds(body)).toEqual(['false', 'false']);
		expect(body.match(/<article/g)).toHaveLength(4);
		// Closed, still found by the browser's find.
		expect(body.match(/hidden="until-found"/g)).toHaveLength(2);
	});

	it('offers what is left to look at only where some is right and some is not', () => {
		expect(of('gradedright', 'gradedwrong')).toContain(m.quiz_review_missed());
		expect(of('gradedright', 'gradedright')).not.toContain(m.quiz_review_missed());
		expect(of('gradedwrong', 'gradedpartial')).not.toContain(m.quiz_review_missed());
	});
});
