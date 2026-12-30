import { describe, expect, it } from 'vitest';
import type {
	MoodleCourseModule,
	MoodleQuiz,
	MoodleQuizAttempt,
	MoodleQuizzesResponse
} from '@mybicocca/data-api/elearning';
import {
	asksCheck,
	attemptDeadline,
	closing,
	combinedOverallFeedback,
	completionOf,
	groupQuizzes,
	lostByAsking,
	matches,
	mayBeOver,
	nextToClose,
	overallFeedbackShown,
	pageCount,
	questionsToReview,
	quizAction,
	ranOut,
	scaledGrade,
	scheduleOf,
	sectionNumber,
	showsCountdown,
	showsProgress,
	submitBy,
	submitsByItself,
	timerPhase,
	timeToAnswer,
	verdictCounts,
	withKnownRules
} from './model.ts';

const NOW = new Date(2026, 9, 27, 10, 0);
const at = (date: Date) => Math.floor(date.getTime() / 1000);

function quiz(overrides: Partial<MoodleQuiz> = {}): MoodleQuiz {
	return {
		id: 1,
		courseModule: 100,
		course: 5,
		name: 'Quiz',
		timeOpen: 0,
		timeClose: 0,
		timeLimit: 0,
		attempts: 0,
		sumGrades: 10,
		grade: 30,
		hasQuestions: 1,
		...overrides
	} as MoodleQuiz;
}

function attempt(overrides: Partial<MoodleQuizAttempt> = {}): MoodleQuizAttempt {
	return {
		id: 1,
		attempt: 1,
		state: 'finished',
		preview: 0,
		timeStart: at(NOW) - 600,
		timeCheckState: null,
		...overrides
	} as MoodleQuizAttempt;
}

const module = (id: number, modName = 'quiz') => ({ id, modName }) as MoodleCourseModule;

describe('closing', () => {
	it('reads today, tomorrow, within two weeks in days, then as a date', () => {
		expect(closing(new Date(2026, 9, 27, 18), NOW).kind).toBe('today');
		expect(closing(new Date(2026, 9, 28, 9), NOW).kind).toBe('tomorrow');
		expect(closing(new Date(2026, 10, 10, 9), NOW)).toMatchObject({ kind: 'days', days: 14 });
		expect(closing(new Date(2026, 10, 11, 9), NOW).kind).toBe('date');
	});
});

describe('groupQuizzes', () => {
	const quizzes = [
		quiz({ id: 1, courseModule: 11 }),
		quiz({ id: 2, courseModule: 12 }),
		quiz({ id: 3, courseModule: 13 })
	];

	it('groups by section in the order of the course page, the rest last', () => {
		const groups = groupQuizzes(quizzes, [
			{ key: 'a', ordinal: 1, title: 'Intro', modules: [module(12), module(40, 'resource')] },
			{ key: 'b', ordinal: 2, title: null, modules: [] },
			{ key: 'c', ordinal: 3, title: 'Week 2', modules: [module(11)] }
		]);
		expect(groups.map((group) => [group.key, group.kind, group.ordinal])).toEqual([
			['a', 'section', 1],
			['c', 'section', 3],
			['other', 'other', null]
		]);
		expect(groups[2].items.map((item) => item.quiz.id)).toEqual([3]);
	});

	it('makes one group of everything when no section lists a quiz', () => {
		const groups = groupQuizzes(quizzes, [
			{ key: 'a', ordinal: 1, title: null, modules: [module(40, 'resource')] }
		]);
		expect(groups).toHaveLength(1);
		expect(groups[0].kind).toBe('all');
	});
});

describe('the list of quizzes', () => {
	const open = (id: number, closesIn: number) =>
		({ quiz: quiz({ id, timeClose: at(NOW) + closesIn }), module: undefined }) as const;
	const group = (...items: ReturnType<typeof open>[]) => ({
		key: 'a',
		kind: 'section' as const,
		ordinal: 1,
		title: null,
		items
	});

	it('filters what is left to do and what closes within two days', () => {
		const soon = open(1, 3600);
		const later = open(2, 5 * 86400);
		const closed = open(3, -60);
		expect([soon, later, closed].filter((item) => matches(item, 'todo', NOW))).toEqual([
			soon,
			later
		]);
		expect([soon, later, closed].filter((item) => matches(item, 'soon', NOW))).toEqual([soon]);
	});

	it('picks the quiz closing first, unless the list is short or starts with it', () => {
		const first = open(1, 5 * 86400);
		const next = open(2, 3600);
		const third = open(3, 9 * 86400);
		expect(nextToClose([group(first, next, third)], NOW, first)).toBe(next);
		expect(nextToClose([group(next, first, third)], NOW, next)).toBeUndefined();
		expect(nextToClose([group(first, next)], NOW, first)).toBeUndefined();
	});
});

describe('scheduleOf', () => {
	it('states an opening still ahead, else the closing, and nothing for a quiz always open', () => {
		const opens = at(NOW) + 3600;
		const closes = at(NOW) + 86400;
		expect(scheduleOf(quiz({ timeOpen: opens, timeClose: closes }), NOW)?.kind).toBe('opens');
		expect(scheduleOf(quiz({ timeOpen: at(NOW) - 60, timeClose: closes }), NOW)?.kind).toBe(
			'closes'
		);
		expect(scheduleOf(quiz({ timeClose: at(NOW) - 60 }), NOW)?.kind).toBe('closed');
		expect(scheduleOf(quiz({ timeOpen: at(NOW) - 60 }), NOW)).toBeNull();
	});
});

describe('sectionNumber', () => {
	it("keeps the Content tab's number, unless the title starts with one", () => {
		const section = { kind: 'section' as const, ordinal: 3 };
		expect(sectionNumber({ ...section, title: 'Grafi' })).toBe(3);
		expect(sectionNumber({ ...section, title: null })).toBe(3);
		expect(sectionNumber({ ...section, title: '2. Variabili' })).toBeNull();
		expect(sectionNumber({ kind: 'other', ordinal: null, title: null })).toBeNull();
	});
});

describe('completionOf', () => {
	it('counts passed as done, failed as not, and leaves what is still to do in the total', () => {
		const tracked = (id: number, state: number) => ({
			quiz: quiz({ id }),
			module: {
				...module(id),
				completion: 2,
				completionData: { state, hasCompletion: true, isAutomatic: true }
			} as MoodleCourseModule
		});
		const items = [0, 1, 2, 3].map((state) => tracked(state, state));
		expect(completionOf([...items, { quiz: quiz({ id: 9 }), module: module(9) }])).toEqual({
			done: 2,
			tracked: 4,
			total: 5
		});
	});
});

describe('until when an attempt can be submitted', () => {
	const END = 1_800_000_000;

	const listed = (state: string, timeCheckState: number, timeModified = END + 20) =>
		attempt({ state, timeCheckState, timeModified, timeStart: END - 1800 });
	const graced = quiz({ overdueHandling: 'graceperiod', gracePeriod: 600 });

	it('counts the grace period from the end that Moodle’s rules give, else from the lists’', () => {
		const until = (END + 600) * 1000;
		expect(submitBy(listed('overdue', END + 20), { endtime: END }, graced)).toBe(until);
		expect(submitBy(listed('inprogress', END), undefined, graced)).toBe(until);
		const timed = { ...graced, timeLimit: 1800, timeClose: END + 100 };
		expect(submitBy(listed('overdue', END + 20), undefined, timed)).toBe(until);
		const closes = { ...graced, timeLimit: 3600, timeClose: END };
		expect(submitBy(listed('overdue', END + 20), undefined, closes)).toBe(until);
	});

	it('takes the time in an overdue attempt only once Moodle has worked it out', () => {
		const until = (END + 600) * 1000;
		expect(submitBy(listed('overdue', END + 600), undefined, quiz())).toBe(until);
		expect(submitBy(listed('overdue', END + 20), undefined, quiz())).toBeNull();
		expect(submitBy(undefined, undefined, graced)).toBeNull();
	});

	it('knows when asking for the rules or the questions could lose the attempt', () => {
		const asked = (
			handling: string | null,
			state: string,
			seconds: number,
			{ clockKnown = true, access }: { clockKnown?: boolean; access?: { endtime: number } } = {}
		) =>
			lostByAsking(
				listed(state, state === 'inprogress' ? END : END + 20),
				quiz({
					overdueHandling: handling,
					gracePeriod: handling === 'graceperiod' ? 600 : null,
					timeLimit: 1800
				}),
				access,
				(END + seconds) * 1000,
				clockKnown
			);
		// With a grace period: from its end on, for as long as a submission is taken.
		for (const state of ['inprogress', 'overdue']) {
			expect([0, 580, 590, 630, 670, 680].map((at) => asked('graceperiod', state, at))).toEqual([
				false,
				false,
				true,
				true,
				true,
				false
			]);
			expect(asked('graceperiod', state, 310, { clockKnown: false })).toBe(true);
			expect(asked('graceperiod', state, 630, { access: { endtime: END + 900 } })).toBe(false);
		}
		// Abandoned from the end on, or perhaps.
		for (const handling of ['autoabandon', null]) {
			expect([-20, -10, 30, 5000].map((at) => asked(handling, 'inprogress', at))).toEqual([
				false,
				true,
				true,
				true
			]);
		}
		expect(asked('autosubmit', 'inprogress', 30)).toBe(false);
		expect(asked('graceperiod', 'finished', 630)).toBe(false);
		const endless = attempt({ state: 'inprogress', timeCheckState: 0, timeStart: END });
		expect(
			lostByAsking(endless, quiz({ overdueHandling: 'autoabandon' }), undefined, END * 2000, true)
		).toBe(false);
	});

	it('has Moodle say how an attempt stands that is opened about when its time ends', () => {
		const over = (handling: string | null, seconds: number, state = 'inprogress') =>
			mayBeOver(listed(state, END), quiz({ overdueHandling: handling }), (END + seconds) * 1000);
		for (const handling of ['graceperiod', 'autoabandon', 'autosubmit', null]) {
			expect([-301, -299, 5000].map((at) => over(handling, at))).toEqual([false, true, true]);
		}
		expect(over('graceperiod', 30, 'overdue')).toBe(false);
	});

	it('knows which quizzes Moodle submits by itself', () => {
		expect(submitsByItself({ overdueHandling: 'autosubmit' })).toBe(true);
		expect(submitsByItself({ overdueHandling: 'graceperiod' })).toBe(false);
		expect(submitsByItself({ overdueHandling: 'autoabandon' })).toBe(false);
		expect(submitsByItself({ overdueHandling: null })).toBe(false);
	});
});

describe('showsProgress', () => {
	it('needs two quizzes, at least half of them tracked', () => {
		expect(showsProgress({ done: 1, tracked: 1, total: 1 })).toBe(false);
		expect(showsProgress({ done: 0, tracked: 2, total: 4 })).toBe(true);
		expect(showsProgress({ done: 0, tracked: 1, total: 4 })).toBe(false);
	});
});

describe('quizAction', () => {
	it('resumes an open attempt even after the quiz closed', () => {
		const open = attempt({ state: 'inprogress', attempt: 2 });
		const closed = quiz({ timeClose: at(NOW) - 60 });
		expect(quizAction(closed, [attempt(), open], NOW)).toEqual({ kind: 'resume', attempt: open });
	});

	it('blocks before opening, after closing, and once attempts run out', () => {
		expect(quizAction(quiz({ timeOpen: at(NOW) + 60 }), [], NOW)).toMatchObject({
			reason: 'upcoming'
		});
		expect(quizAction(quiz({ timeClose: at(NOW) - 60 }), [], NOW)).toMatchObject({
			reason: 'closed'
		});
		expect(quizAction(quiz({ attempts: 1 }), [attempt()], NOW)).toMatchObject({
			reason: 'exhausted'
		});
	});

	it('leaves previews out of the attempts used and numbers the next one', () => {
		const used = [attempt({ attempt: 1 }), attempt({ attempt: 2, preview: 1 })];
		expect(quizAction(quiz({ attempts: 2 }), used, NOW)).toEqual({ kind: 'start', number: 2 });
	});

	it('follows Moodle when it refuses access or a new attempt', () => {
		const access = { canAttempt: true, preventAccessReasons: ['Password'] };
		expect(quizAction(quiz(), [], NOW, access)).toMatchObject({ reason: 'denied' });
		const wait = {
			endtime: null,
			ispreflightcheckrequired: true,
			preventnewattemptreasons: ['Potrai iniziare un nuovo tentativo dopo le 11:00']
		};
		expect(quizAction(quiz(), [attempt()], NOW, undefined, wait)).toMatchObject({
			reason: 'denied'
		});
	});

	it('sends an open attempt that asks for a check, such as a password, to the site', () => {
		const open = attempt({ state: 'inprogress' });
		const check = { endtime: null, ispreflightcheckrequired: true, preventnewattemptreasons: [] };
		expect(quizAction(quiz(), [open], NOW, undefined, check)).toEqual({
			kind: 'site',
			attempt: open
		});
		expect(
			quizAction(quiz(), [open], NOW, undefined, { ...check, ispreflightcheckrequired: false })
		).toEqual({ kind: 'resume', attempt: open });
	});

	it('reads the check as about an attempt only while it is open', () => {
		const check = { ispreflightcheckrequired: true };
		expect(asksCheck(attempt({ state: 'inprogress' }), check)).toBe(true);
		expect(asksCheck(attempt({ state: 'finished' }), check)).toBe(false);
		expect(asksCheck(undefined, check)).toBe(false);
	});
});

describe('grades and pages', () => {
	it('puts raw marks on the quiz scale', () => {
		expect(scaledGrade(7.5, quiz({ sumGrades: 10, grade: 30 }))).toBe(22.5);
		expect(scaledGrade(7.5, quiz({ sumGrades: 0 }))).toBe(7.5);
		expect(scaledGrade(null, quiz())).toBeNull();
	});

	it('counts the page breaks of a layout', () => {
		expect(pageCount('1,2,0,3,0')).toBe(2);
		expect(pageCount('')).toBeNull();
	});
});

describe('attempt timing', () => {
	const start = at(NOW) - 600;

	it("ends when Moodle's access rules say, and until they answer, at its check time", () => {
		const record = { timeCheckState: start + 1800 };
		expect(attemptDeadline(record, { endtime: start + 3600 })).toBe((start + 3600) * 1000);
		expect(attemptDeadline(record, undefined)).toBe((start + 1800) * 1000);
		expect(attemptDeadline(record, { endtime: 0 })).toBeNull();
		expect(attemptDeadline({ timeCheckState: null }, undefined)).toBeNull();
	});

	it('tells an attempt in progress whose time Moodle says has run out', () => {
		const open = { state: 'inprogress', timeCheckState: start + 1800 } as const;
		const now = NOW.getTime();
		expect(ranOut(open, { endtime: at(NOW) - 1 }, now)).toBe(true);
		expect(ranOut(open, { endtime: at(NOW) + 60 }, now)).toBe(false);
		expect(ranOut(open, { endtime: 0 }, now)).toBe(false);
		expect(ranOut({ ...open, state: 'overdue' }, { endtime: at(NOW) - 1 }, now)).toBe(false);
	});

	it('shows an untimed countdown only in the last hour', () => {
		const now = NOW.getTime();
		expect(showsCountdown({ timeLimit: 0 }, now + 2 * 3600_000, now)).toBe(false);
		expect(showsCountdown({ timeLimit: 0 }, now + 1800_000, now)).toBe(true);
		expect(showsCountdown({ timeLimit: 600 }, now + 2 * 3600_000, now)).toBe(true);
	});

	it('warns from five minutes and alarms in the last one', () => {
		expect(timerPhase(6 * 60_000)).toBe('calm');
		expect(timerPhase(5 * 60_000)).toBe('warning');
		expect(timerPhase(59_000)).toBe('danger');
		expect(timerPhase(0)).toBe('expired');
	});
});

describe('overallFeedbackShown', () => {
	const now = NOW.getTime();
	const finished = { state: 'finished', timeFinish: at(NOW) - 3600 } as const;
	const withFeedback = (overrides: Partial<MoodleQuiz> = {}) =>
		quiz({ hasFeedback: 1, reviewOverallFeedback: 0x01110, timeClose: 0, ...overrides });

	it('shows nothing for a quiz without feedback, or before an attempt is finished', () => {
		expect(overallFeedbackShown(quiz({ hasFeedback: 0 }), [finished], now)).toBe(false);
		expect(overallFeedbackShown(withFeedback(), [], now)).toBe(false);
	});

	it('follows the review settings for the time each attempt is in', () => {
		const afterClose = withFeedback({ reviewOverallFeedback: 0x00010 });
		expect(overallFeedbackShown(afterClose, [finished], now)).toBe(false);
		expect(overallFeedbackShown({ ...afterClose, timeClose: at(NOW) - 60 }, [finished], now)).toBe(
			true
		);
		const immediately = withFeedback({ reviewOverallFeedback: 0x01000 });
		expect(
			overallFeedbackShown(immediately, [{ ...finished, timeFinish: at(NOW) - 60 }], now)
		).toBe(true);
		expect(overallFeedbackShown(immediately, [finished], now)).toBe(false);
	});

	it('hides it while an attempt is in progress, whatever the settings', () => {
		const open = { state: 'inprogress', timeFinish: 0 } as const;
		expect(overallFeedbackShown(withFeedback(), [finished, open], now)).toBe(false);
		expect(
			overallFeedbackShown(withFeedback({ reviewOverallFeedback: null }), [finished, open], now)
		).toBe(false);
	});

	it("needs every attempt to allow it, and takes Moodle's default when the settings are hidden", () => {
		const later = withFeedback({ reviewOverallFeedback: 0x00100 });
		expect(
			overallFeedbackShown(later, [finished, { ...finished, timeFinish: at(NOW) - 30 }], now)
		).toBe(false);
		expect(
			overallFeedbackShown(withFeedback({ reviewOverallFeedback: null }), [finished], now)
		).toBe(true);
	});
});

describe('overallFeedbackShown with combined review options', () => {
	const now = NOW.getTime();
	const finished = { state: 'finished', timeFinish: at(NOW) - 3600 } as const;
	const open = { state: 'inprogress', timeFinish: 0 } as const;
	const hidden = quiz({ hasFeedback: 1, reviewOverallFeedback: null, timeClose: 0 });

	it("takes Moodle's answer when the settings are hidden and it is the same for every attempt", () => {
		expect(overallFeedbackShown(hidden, [finished], now, { some: true, all: true })).toBe(true);
		expect(overallFeedbackShown(hidden, [finished], now, { some: false, all: false })).toBe(false);
	});

	it('falls back to the default rule for each attempt when only some allow it', () => {
		const mixed = { some: true, all: false };
		expect(overallFeedbackShown(hidden, [finished], now, mixed)).toBe(true);
		expect(overallFeedbackShown(hidden, [finished, open], now, mixed)).toBe(false);
	});

	it('ignores it when the quiz states its own settings', () => {
		const stated = quiz({ hasFeedback: 1, reviewOverallFeedback: 0x00010, timeClose: 0 });
		expect(overallFeedbackShown(stated, [finished], now, { some: true, all: true })).toBe(false);
	});
});

describe('combinedOverallFeedback', () => {
	it('reads the overall-feedback option of both lists', () => {
		const option = (name: string, value: number) => ({ name, value });
		expect(
			combinedOverallFeedback({
				someoptions: [option('feedback', 1), option('overallfeedback', 1)],
				alloptions: [option('feedback', 1), option('overallfeedback', 0)]
			})
		).toEqual({ some: true, all: false });
	});
});

describe('questionsToReview', () => {
	const question = (id: string, state: string | null) => ({ id, state, body: { kind: 'text' } });
	const info = (id: string) => ({ id, state: null, body: { kind: 'info' } });
	const left = (...questions: ReturnType<typeof question>[]) =>
		questionsToReview(questions).map(({ id }) => id);

	it('keeps all but those answered right, in their order', () => {
		expect(
			left(
				question('1', 'gradedright'),
				question('2', 'gradedwrong'),
				question('3', 'gaveup'),
				question('4', 'mangrright'),
				question('5', 'gradedpartial'),
				question('6', 'needsgrading'),
				question('7', null)
			)
		).toEqual(['2', '3', '5', '6', '7']);
	});

	it('keeps a description with the questions it introduces', () => {
		expect(
			left(
				info('a'),
				question('1', 'gradedright'),
				info('b'),
				info('c'),
				question('2', 'gradedright'),
				question('3', 'gradedwrong'),
				question('4', 'gradedwrong')
			)
		).toEqual(['b', 'c', '3', '4']);
	});

	it('has none left where all is right', () => {
		expect(left(info('a'), question('1', 'gradedright'))).toEqual([]);
	});
});

describe('verdictCounts', () => {
	it('counts manual and automatic grading alike and skips descriptions', () => {
		expect(
			verdictCounts(['gradedright', 'mangrright', 'gradedpartial', 'gaveup', 'needsgrading', null])
		).toEqual({ correct: 2, partial: 1, wrong: 0, unanswered: 1, pending: 1 });
	});
});

describe('timeToAnswer', () => {
	const MINUTE = 60_000;
	const lasts = (overrides: Partial<MoodleQuiz>, now = NOW.getTime()) =>
		timeToAnswer(quiz(overrides), now);
	const closes = (minutes: number) => at(NOW) + minutes * 60;

	it.each([
		['closes sooner than its time', { timeLimit: 1800, timeClose: closes(10) }, 10 * MINUTE],
		['closes later', { timeLimit: 1800, timeClose: closes(40) }, 30 * MINUTE],
		['closes as its time ends', { timeLimit: 1800, timeClose: closes(30) }, 30 * MINUTE],
		['never closes', { timeLimit: 1800, timeClose: 0 }, 30 * MINUTE],
		['whose closing is not known', { timeLimit: 1800, timeClose: null }, 30 * MINUTE],
		['has no time, and closes within the hour', { timeClose: closes(20) }, 20 * MINUTE],
		['has no time, and closes another day', { timeClose: closes(2000) }, null],
		['has no time and never closes', {}, null],
		['has closed', { timeLimit: 1800, timeClose: closes(-1) }, 0]
	])('of a quiz that %s', (_, overrides, expected) => {
		expect(lasts(overrides)).toBe(expected);
	});

	it('goes by the student’s own extension, which the list gives in place of the quiz’s', () => {
		const forAll = { timeLimit: 1800, timeClose: closes(10) };
		expect(lasts({ ...forAll, timeClose: closes(70) })).toBe(30 * MINUTE);
		expect(lasts({ timeLimit: 2700, timeClose: closes(70) })).toBe(45 * MINUTE);
	});
});

describe('withKnownRules', () => {
	const list = (overdueHandling: string | null, gracePeriod: number | null, id = 7) =>
		({ quizzes: [{ id, name: 'now', overdueHandling, gracePeriod }] }) as MoodleQuizzesResponse;

	it('keeps what is known of late attempts where Moodle says nothing of them', () => {
		expect(withKnownRules(list(null, null), list('graceperiod', 600))).toEqual(
			list('graceperiod', 600)
		);
	});

	it('takes both from Moodle where it names them', () => {
		const now = list('autoabandon', 0);
		expect(withKnownRules(now, list('graceperiod', 600))).toEqual(now);
	});

	it('knows nothing of a quiz never listed with them', () => {
		const now = list(null, null);
		expect(withKnownRules(now, undefined)).toEqual(now);
		expect(withKnownRules(now, list('autosubmit', 0, 8))).toEqual(now);
	});
});
