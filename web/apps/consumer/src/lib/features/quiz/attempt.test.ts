import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MoodleQuizQuestion } from '@mybicocca/data-api/elearning';
import { DataFailure } from '#lib/data/errors.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { AttemptClock } from './clock.svelte.ts';
import { AttemptEnding } from './ending.svelte.ts';
import { AttemptSession } from './attempt.svelte.ts';
import { SubmitCheck } from './submit.svelte.ts';

vi.mock('./queries.ts', () => ({ invalidateAttempts: () => undefined }));

type Data = { name: string; value: string }[];

/** A two-page attempt, one multiple-choice question per page, as Moodle renders it. */
function question(slot: number, sequence = 1): MoodleQuizQuestion {
	const prefix = `q9:${slot}_`;
	return {
		slot,
		type: 'multichoice',
		page: slot - 1,
		questionNumber: String(slot),
		number: slot,
		html: `<div class="formulation"><input type="hidden" name="${prefix}:sequencecheck" value="${sequence}">
		<div class="qtext">Domanda ${slot}</div><div class="answer">
		<div class="r0"><input type="radio" name="${prefix}answer" value="0"><label>A</label></div>
		<div class="r1"><input type="radio" name="${prefix}answer" value="1"><label>B</label></div></div></div>`,
		sequenceCheck: sequence,
		flagged: false,
		state: 'todo',
		mark: null,
		maxMark: 1
	} as MoodleQuizQuestion;
}

/** Moodle's quiz calls, recorded in order; each answers at once unless a test holds it. */
function fakeMoodle() {
	const calls: { fn: string; data?: Data; page?: number }[] = [];
	const held: Record<string, PromiseWithResolvers<unknown> | undefined> = {};
	const answer = <T>(fn: string, value: T): Promise<T> => {
		const hold = held[fn];
		held[fn] = undefined;
		return hold ? (hold.promise as Promise<T>) : Promise.resolve(value);
	};
	const quiz = {
		getAttemptData: (_id: number, page: number) => {
			calls.push({ fn: 'getAttemptData', page });
			return answer('getAttemptData', {
				attempt: { id: 1, state: 'inprogress' },
				nextPage: page === 0 ? 1 : -1,
				questions: [question(page + 1)],
				messages: [],
				warnings: []
			});
		},
		saveAttempt: (_id: number, data: Data) => {
			calls.push({ fn: 'saveAttempt', data });
			return answer('saveAttempt', { status: true, warnings: [] });
		},
		processAttempt: (_id: number, _auth: unknown, options: { data: Data }) => {
			calls.push({ fn: 'processAttempt', data: options.data });
			return answer('processAttempt', { state: 'finished', warnings: [] });
		},
		getAttemptSummary: () => {
			calls.push({ fn: 'getAttemptSummary' });
			return answer('getAttemptSummary', {
				questions: [question(1, 3), question(2, 5)],
				totalUnanswered: 2,
				warnings: []
			});
		}
	};
	const scope = {
		api: { moodle: <T>(call: (moodle: unknown, auth: unknown) => Promise<T>) => call({ quiz }, {}) }
	} as unknown as SessionScope;
	/** The next call to `fn` waits until the test settles it. */
	const hold = (fn: string) => {
		const deferred = Promise.withResolvers<unknown>();
		held[fn] = deferred;
		return deferred;
	};
	return { calls, scope, hold };
}

function session(
	moodle: ReturnType<typeof fakeMoodle>,
	autoSavePeriod: number | null = 60,
	deadline: () => number | null = () => null
) {
	const attempt = new AttemptSession({
		scope: () => moodle.scope,
		courseId: 5,
		quizId: 7,
		attemptId: 1,
		autoSavePeriod: () => autoSavePeriod,
		deadline
	});
	attempt.ahead = 0;
	return attempt;
}

const names = (data: Data | undefined) =>
	Object.fromEntries((data ?? []).map((f) => [f.name, f.value]));

describe('AttemptSession', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it('saves the changed answers before it loads another page', async () => {
		const moodle = fakeMoodle();
		const attempt = session(moodle);
		await attempt.load(0);
		attempt.answer(1, 'q9:1_answer', '1');
		await attempt.load(1);
		expect(moodle.calls.map((call) => call.fn)).toEqual([
			'getAttemptData',
			'saveAttempt',
			'getAttemptData'
		]);
		expect(names(moodle.calls[1].data)).toEqual({
			'q9:1_:sequencecheck': '1',
			'q9:1_answer': '1',
			'q9:1_:flagged': '0'
		});
		expect(attempt.dirty).toBe(false);
		expect(attempt.saveState).toBe('saved');
	});

	it('keeps answers a failed save lost, and sends them with the next one', async () => {
		const moodle = fakeMoodle();
		const attempt = session(moodle);
		await attempt.load(0);
		attempt.answer(1, 'q9:1_answer', '0');
		moodle
			.hold('saveAttempt')
			.reject(new DataFailure({ kind: 'unavailable', service: 'moodle', status: 503 }));
		await expect(attempt.flush()).rejects.toBeInstanceOf(DataFailure);
		expect(attempt.saveState).toBe('error');
		expect(attempt.dirty).toBe(true);
		await attempt.flush();
		expect(names(moodle.calls.at(-1)?.data)).toMatchObject({ 'q9:1_answer': '0' });
		expect(attempt.saveState).toBe('saved');
	});

	it('counts answers on their way as unsaved until Moodle has them', async () => {
		const moodle = fakeMoodle();
		const attempt = session(moodle);
		await attempt.load(0);
		attempt.answer(1, 'q9:1_answer', '0');
		const save = moodle.hold('saveAttempt');
		const flushed = attempt.flush();
		expect(attempt.dirty).toBe(true);
		save.resolve({ status: true, warnings: [] });
		await flushed;
		expect(attempt.dirty).toBe(false);
	});

	it('counts a second save on its way as unsaved, also once the first has ended well', async () => {
		const moodle = fakeMoodle();
		const attempt = session(moodle);
		await attempt.load(0);
		attempt.answer(1, 'q9:1_answer', '0');
		const first = moodle.hold('saveAttempt');
		const one = attempt.flush();
		await vi.advanceTimersByTimeAsync(0);
		attempt.answer(1, 'q9:1_answer', '1');
		const second = moodle.hold('saveAttempt');
		const two = attempt.flush();
		first.resolve({ status: true, warnings: [] });
		await one;
		expect(attempt.dirty).toBe(true);
		second.resolve({ status: true, warnings: [] });
		await two;
		expect(attempt.dirty).toBe(false);
	});

	it('keeps an answer unsaved when its save fails before a later one ends well', async () => {
		const moodle = fakeMoodle();
		const attempt = session(moodle);
		await attempt.load(0);
		attempt.answer(1, 'q9:1_answer', '0');
		const save = moodle.hold('saveAttempt');
		const first = attempt.flush();
		await vi.advanceTimersByTimeAsync(0);
		attempt.toggleFlag(2);
		const second = attempt.flush();
		save.reject(new DataFailure({ kind: 'network' }));
		await expect(first).rejects.toBeInstanceOf(DataFailure);
		await second;
		expect(attempt.dirty).toBe(true);
		await attempt.flush();
		expect(names(moodle.calls.at(-1)?.data)).toMatchObject({ 'q9:1_answer': '0' });
		expect(attempt.dirty).toBe(false);
	});

	it('sends nothing but the submission once time is up, with the answers kept for it', async () => {
		const moodle = fakeMoodle();
		let end = Infinity;
		const attempt = session(moodle, 60, () => end);
		await attempt.load(0);
		attempt.answer(1, 'q9:1_answer', '1');
		end = Date.now();
		// The autosave falls due, as it does when a phone wakes after the end.
		await vi.advanceTimersByTimeAsync(60_000);
		await attempt.flush();
		expect(moodle.calls.map((call) => call.fn)).toEqual(['getAttemptData']);
		expect(attempt.dirty).toBe(true);
		expect(await attempt.submit()).toEqual({ ok: true, overdue: false });
		expect(moodle.calls.map((call) => call.fn)).toEqual(['getAttemptData', 'processAttempt']);
		expect(names(moodle.calls[1].data)).toMatchObject({ 'q9:1_answer': '1' });
		expect(attempt.dirty).toBe(false);
	});

	it('drops a page asked for before the end when the save before it fails after the end', async () => {
		const moodle = fakeMoodle();
		let end = Infinity;
		const attempt = session(moodle, 60, () => end);
		await attempt.load(0);
		attempt.answer(1, 'q9:1_answer', '1');
		const save = moodle.hold('saveAttempt');
		const loaded = attempt.load(1);
		await vi.advanceTimersByTimeAsync(0);
		end = Date.now() + 5_000;
		await vi.advanceTimersByTimeAsync(6_000);
		const submitted = attempt.submit();
		save.reject(new DataFailure({ kind: 'network' }));
		await Promise.all([loaded, submitted]);
		expect(moodle.calls.map((call) => call.fn)).toEqual([
			'getAttemptData',
			'saveAttempt',
			'processAttempt'
		]);
		expect(attempt.loading).toBe(false);
		expect(attempt.late).toBe(false);
	});

	it('keeps a save for the submission that waited for another until after the end', async () => {
		const moodle = fakeMoodle();
		let end = Infinity;
		const attempt = session(moodle, 60, () => end);
		await attempt.load(0);
		attempt.answer(1, 'q9:1_answer', '0');
		const save = moodle.hold('saveAttempt');
		void attempt.flush();
		await vi.advanceTimersByTimeAsync(0);
		attempt.answer(1, 'q9:1_answer', '1');
		const second = attempt.flush();
		end = Date.now() + 1_000;
		await vi.advanceTimersByTimeAsync(2_000);
		save.resolve({ status: true, warnings: [] });
		await second;
		expect(attempt.dirty).toBe(true);
		await attempt.submit();
		expect(moodle.calls.map((call) => call.fn)).toEqual([
			'getAttemptData',
			'saveAttempt',
			'processAttempt'
		]);
		expect(names(moodle.calls[2].data)).toMatchObject({ 'q9:1_answer': '1' });
	});

	it('asks for no summary with answers unsaved after the end', async () => {
		const moodle = fakeMoodle();
		let end = Infinity;
		const attempt = session(moodle, 60, () => end);
		await attempt.load(0);
		attempt.answer(1, 'q9:1_answer', '1');
		end = Date.now();
		await expect(attempt.check()).rejects.toBeInstanceOf(DataFailure);
		await expect(attempt.resync()).rejects.toBeInstanceOf(DataFailure);
		expect(moodle.calls.map((call) => call.fn)).toEqual(['getAttemptData']);
	});

	it('knows a submission as late that waited for a save until long after the end', async () => {
		const moodle = fakeMoodle();
		let end = Infinity;
		const attempt = session(moodle, 60, () => end);
		await attempt.load(0);
		attempt.answer(1, 'q9:1_answer', '1');
		const save = moodle.hold('saveAttempt');
		void attempt.flush().catch(() => undefined);
		await vi.advanceTimersByTimeAsync(0);
		end = Date.now() + 1_000;
		await vi.advanceTimersByTimeAsync(1_000);
		const submitted = attempt.submit();
		await vi.advanceTimersByTimeAsync(65_000);
		save.reject(new DataFailure({ kind: 'timeout' }));
		expect(await submitted).toEqual({ ok: true, overdue: false });
		expect(attempt.dirty).toBe(false);
		expect(attempt.late).toBe(true);
	});

	it('keeps the answers of an attempt Moodle abandoned as unsaved', async () => {
		const moodle = fakeMoodle();
		const attempt = session(moodle);
		await attempt.load(0);
		attempt.answer(1, 'q9:1_answer', '1');
		moodle.hold('processAttempt').resolve({ state: 'abandoned', warnings: [] });
		expect((await attempt.submit()).ok).toBe(false);
		expect(attempt.dirty).toBe(true);
	});

	it('tells an offline save apart from a failed one', async () => {
		const moodle = fakeMoodle();
		const attempt = session(moodle);
		await attempt.load(0);
		attempt.answer(1, 'q9:1_answer', '0');
		moodle.hold('saveAttempt').reject(new DataFailure({ kind: 'offline' }));
		await attempt.flush().catch(() => undefined);
		expect(attempt.saveState).toBe('offline');
	});

	it('autosaves when the first change falls due; a flag only brings the save closer', async () => {
		const moodle = fakeMoodle();
		const attempt = session(moodle, 60);
		await attempt.load(0);
		attempt.answer(1, 'q9:1_answer', '0');
		await vi.advanceTimersByTimeAsync(30_000);
		attempt.answer(1, 'q9:1_answer', '1');
		await vi.advanceTimersByTimeAsync(29_000);
		expect(moodle.calls.filter((call) => call.fn === 'saveAttempt')).toHaveLength(0);
		await vi.advanceTimersByTimeAsync(1_000);
		expect(moodle.calls.filter((call) => call.fn === 'saveAttempt')).toHaveLength(1);

		attempt.answer(1, 'q9:1_answer', '0');
		await vi.advanceTimersByTimeAsync(10_000);
		attempt.toggleFlag(1);
		await vi.advanceTimersByTimeAsync(1_500);
		const saves = moodle.calls.filter((call) => call.fn === 'saveAttempt');
		expect(saves).toHaveLength(2);
		expect(names(saves[1].data)).toMatchObject({ 'q9:1_:flagged': '1' });
	});

	it('never autosaves where the site turned it off', async () => {
		const moodle = fakeMoodle();
		const attempt = session(moodle, 0);
		await attempt.load(0);
		attempt.answer(1, 'q9:1_answer', '0');
		await vi.advanceTimersByTimeAsync(600_000);
		expect(moodle.calls.filter((call) => call.fn === 'saveAttempt')).toHaveLength(0);
		expect(attempt.saveState).toBe('pending');
	});

	it('submits after the save in flight, with the answers changed since', async () => {
		const moodle = fakeMoodle();
		const attempt = session(moodle);
		await attempt.load(0);
		await attempt.load(1);
		attempt.answer(1, 'q9:1_answer', '1');
		const saving = moodle.hold('saveAttempt');
		const flushed = attempt.flush();
		attempt.answer(2, 'q9:2_answer', '0');
		const submitted = attempt.submit();
		await vi.advanceTimersByTimeAsync(0);
		expect(moodle.calls.at(-1)?.fn).toBe('saveAttempt');
		saving.resolve({ status: true, warnings: [] });
		await flushed;
		expect(await submitted).toEqual({ ok: true, overdue: false });
		const process = moodle.calls.at(-1);
		expect(process?.fn).toBe('processAttempt');
		expect(names(process?.data)).toEqual({
			'q9:2_:sequencecheck': '1',
			'q9:2_answer': '0',
			'q9:2_:flagged': '0'
		});
	});

	it('reports an attempt Moodle keeps open for its grace period as overdue', async () => {
		const moodle = fakeMoodle();
		const attempt = session(moodle);
		await attempt.load(0);
		moodle.hold('processAttempt').resolve({ state: 'overdue', warnings: [] });
		expect(await attempt.submit()).toEqual({ ok: true, overdue: true });
	});

	it('takes the sequence checks Moodle has now and saves again after a refusal', async () => {
		const moodle = fakeMoodle();
		const attempt = session(moodle);
		await attempt.load(0);
		attempt.answer(1, 'q9:1_answer', '1');
		moodle.hold('saveAttempt').reject(
			new DataFailure({
				kind: 'rejected',
				service: 'moodle',
				status: 200,
				code: 'submissionoutofsequence',
				message: ''
			})
		);
		await attempt.flush().catch(() => undefined);
		await attempt.resync();
		expect(names(moodle.calls.at(-1)?.data)).toMatchObject({
			'q9:1_:sequencecheck': '3',
			'q9:1_answer': '1'
		});
		expect(attempt.questions[0].fields['q9:1_:sequencecheck']).toBe('3');
	});

	it('checks before submitting with one save and one summary, and leaves a failed save to the student', async () => {
		const moodle = fakeMoodle();
		const attempt = session(moodle);
		const count = (fn: string) => moodle.calls.filter((call) => call.fn === fn).length;
		const check = new SubmitCheck({
			prepare: () => attempt.check(),
			submit: () => attempt.submit()
		});
		await attempt.load(0);
		attempt.answer(1, 'q9:1_answer', '1');
		check.show();
		await vi.advanceTimersByTimeAsync(0);
		expect([count('saveAttempt'), count('getAttemptSummary')]).toEqual([1, 1]);
		expect(check.items?.map((item) => item.answered)).toEqual(['complete', 'empty']);
		check.close();

		attempt.answer(1, 'q9:1_answer', '0');
		moodle
			.hold('saveAttempt')
			.reject(new DataFailure({ kind: 'unavailable', service: 'moodle', status: 503 }));
		check.show();
		await vi.advanceTimersByTimeAsync(600_000);
		expect([count('saveAttempt'), count('getAttemptSummary')]).toEqual([2, 1]);
		expect(check.failure?.kind).toBe('unavailable');
		expect(check.items).toBeUndefined();

		await check.check();
		expect([count('saveAttempt'), count('getAttemptSummary')]).toEqual([3, 2]);
		expect(check.failure).toBeUndefined();
	});

	it("lists the page's questions as answered locally, the others as Moodle says", async () => {
		const moodle = fakeMoodle();
		const attempt = session(moodle);
		await attempt.load(0);
		await attempt.summarize();
		attempt.answer(1, 'q9:1_answer', '0');
		attempt.toggleFlag(1);
		expect(attempt.navItems).toEqual([
			{ slot: 1, number: '1', page: 0, answered: 'complete', flagged: true },
			{ slot: 2, number: '2', page: 1, answered: 'empty', flagged: false }
		]);
	});
});

const MINUTE = 60_000;

/** Moodle by its own clock, `ahead` ms of the device's, and an `end` the page may not know yet. */
function timedMoodle(
	ahead: number,
	end: number,
	shown = end,
	handling: 'autosubmit' | 'autoabandon' = 'autosubmit'
) {
	const calls: string[] = [];
	const server = {
		answers: '',
		state: 'inprogress',
		sequence: 1,
		modified: 0,
		silent: false,
		lost: false,
		back: 0,
		travel: 0,
		/** How long each question takes to arrive, in milliseconds. */
		slow: {} as Record<string, number>,
		/** The end the teacher moves it to. */
		extend: (ms: number) => (end += ms)
	};
	const time = () => Math.floor((Date.now() + ahead) / 1000) * 1000;
	const closed = () =>
		new DataFailure({
			kind: 'rejected',
			service: 'moodle',
			status: 200,
			code: 'attemptalreadyclosed',
			message: ''
		});
	/** Asked anything but to take a step, it first looks whether time is up. */
	const checkTime = () => {
		if (server.state === 'inprogress' && time() >= end) {
			server.state = handling === 'autosubmit' ? 'finished' : 'abandoned';
		}
		if (server.state !== 'inprogress') throw closed();
	};
	const answer = async <T>(fn: string, run: () => T) => {
		calls.push(fn);
		const slow = server.slow[fn];
		if (slow) await new Promise((resolve) => setTimeout(resolve, slow));
		if (server.silent && fn === 'attempts') throw new DataFailure({ kind: 'network' });
		vi.setSystemTime(Date.now() + server.travel);
		const result = run();
		if (fn === 'step') vi.setSystemTime(Date.now() + server.back);
		if (server.lost) {
			server.lost = false;
			throw new DataFailure({ kind: 'network' });
		}
		return result;
	};
	const take = (data: Data) => {
		const value = names(data)['q9:1_answer'];
		if (value !== undefined && value !== server.answers) {
			server.answers = value;
			return true;
		}
		return false;
	};
	const quiz = {
		/** The list looks at no attempt's time. */
		getUserAttempts: async () =>
			answer('attempts', () => ({
				attempts: [{ id: 1, state: server.state, timeModified: Math.floor(server.modified / 1000) }]
			})),
		getAttemptData: async () =>
			answer('data', () => {
				checkTime();
				return {
					attempt: { id: 1, state: 'inprogress', timeModified: Math.floor(server.modified / 1000) },
					nextPage: -1,
					questions: [question(1, server.sequence)]
				};
			}),
		getAttemptSummary: async () =>
			answer('summary', () => {
				checkTime();
				return { questions: [question(1, server.sequence)] };
			}),
		saveAttempt: async (_id: number, data: Data) =>
			answer('save', () => {
				checkTime();
				if (names(data)['q9:1_:sequencecheck'] === String(server.sequence)) take(data);
				return { status: true };
			}),
		processAttempt: async (
			_id: number,
			_auth: unknown,
			options: { data: Data; finishAttempt: boolean }
		) =>
			answer(options.finishAttempt ? 'finish' : 'step', () => {
				if (server.state !== 'inprogress') throw closed();
				const check = names(options.data)['q9:1_:sequencecheck'];
				if (check !== undefined && check !== String(server.sequence)) {
					throw new DataFailure({
						kind: 'rejected',
						service: 'moodle',
						status: 200,
						code: 'submissionoutofsequencefriendlymessage',
						message: ''
					});
				}
				if (time() <= end + MINUTE && take(options.data)) server.sequence++;
				if (options.finishAttempt || time() > end - 2000) server.state = 'finished';
				server.modified = time();
				return { state: server.state };
			})
	};
	const scope = {
		api: { moodle: <T>(call: (moodle: unknown, auth: unknown) => Promise<T>) => call({ quiz }, {}) }
	} as unknown as SessionScope;
	const over: unknown[] = [];
	const deadline = () => shown;
	const attempt = new AttemptSession({
		scope: () => scope,
		courseId: 5,
		quizId: 7,
		attemptId: 1,
		autoSavePeriod: () => 60,
		deadline,
		renewDeadline: async () => {
			calls.push('access');
			shown = end;
		},
		onover: (result) => over.push(result)
	});
	return { attempt, server, calls, over, deadline };
}

describe("AttemptSession by Moodle's clock", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(1_800_000_000_000);
	});
	afterEach(() => vi.useRealTimers());

	it.each([
		['fast', -5 * MINUTE],
		['slow', 5 * MINUTE]
	])('counts by it from the start on a device 5 minutes %s', async (_name, ahead) => {
		const end = Date.now() + ahead + 10 * MINUTE;
		const { attempt, calls } = timedMoodle(ahead, end);
		await attempt.load(0);
		expect(await attempt.handIn()).toEqual({ ok: true, overdue: false, running: true });
		expect(Math.abs(end - attempt.now() - 10 * MINUTE)).toBeLessThan(1000);
		expect(calls).toEqual(['data', 'step', 'attempts']);
	});

	it.each([1_100, 1_400, 1_900, 1_999, 2_600])(
		'hands in at the real end on a device %i ms fast',
		async (fast) => {
			vi.setSystemTime(1_800_000_000_000 + fast + 320);
			const end = 1_800_000_060_000;
			const { attempt, server, calls } = timedMoodle(-fast, end);
			await attempt.load(0);
			await attempt.handIn();
			attempt.answer(1, 'q9:1_answer', '1');
			await vi.advanceTimersByTimeAsync(end - attempt.now());
			calls.length = 0;
			expect(await attempt.handIn()).toEqual({ ok: true, overdue: false });
			expect(calls).toEqual(['step']);
			expect(server).toMatchObject({ answers: '1', state: 'finished' });
			expect(Math.abs(Date.now() - fast - end)).toBeLessThan(1_000);
		}
	);

	it('goes on to the new end when the teacher moved it meanwhile', async () => {
		const shown = Date.now() + MINUTE;
		const { attempt, server, calls } = timedMoodle(0, shown + 10 * MINUTE, shown);
		await attempt.load(0);
		await attempt.handIn();
		attempt.answer(1, 'q9:1_answer', '0');
		await vi.advanceTimersByTimeAsync(MINUTE + 5);
		expect(await attempt.handIn()).toMatchObject({ ok: true, running: true });
		expect(calls).toContain('access');
		expect(attempt.onlySubmits).toBe(false);
		attempt.answer(1, 'q9:1_answer', '1');
		await attempt.flush();
		expect(server).toMatchObject({ answers: '1', state: 'inprogress' });
		await vi.advanceTimersByTimeAsync(10 * MINUTE);
		attempt.answer(1, 'q9:1_answer', '0');
		await attempt.handIn();
		expect(server).toMatchObject({ answers: '0', state: 'finished' });
	});

	it.each(Array.from({ length: 40 }, (_, i) => -2_000 + i * 100 + 7))(
		'hands in at the moved end, by the countdown, on a device %i ms off',
		async (ahead) => {
			vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
			const shown = 1_800_000_060_000;
			vi.setSystemTime(1_800_000_000_000 - ahead);
			const { attempt, server, deadline } = timedMoodle(ahead, shown + 2 * MINUTE, shown);
			await attempt.load(0);
			let left = false;
			const ending: AttemptEnding = new AttemptEnding({
				submit: () => attempt.submit(),
				handIn: () => attempt.handIn(),
				goesOn: () => clock.again(),
				interrupt: () => undefined,
				leave: () => (left = true)
			});
			await ending.check();
			const clock: AttemptClock = new AttemptClock({
				deadline,
				time: () => attempt.now(),
				timeLimit: () => 600,
				running: () => !left,
				onphase: (phase) => {
					if (phase === 'expired') void ending.expire();
				}
			});
			const stop = clock.start();
			await vi.advanceTimersByTimeAsync(59_000);
			attempt.answer(1, 'q9:1_answer', '0');
			await vi.advanceTimersByTimeAsync(MINUTE);
			expect(server.state).toBe('inprogress');
			attempt.answer(1, 'q9:1_answer', '1');
			await vi.advanceTimersByTimeAsync(MINUTE + 5_000);
			stop();
			vi.unstubAllGlobals();
			expect(server).toMatchObject({ answers: '1', state: 'finished' });
			expect(left).toBe(true);
			expect(attempt.late).toBe(false);
		}
	);

	it('counts an answer given while the last step was on its way as not taken', async () => {
		const end = Date.now() + 10 * MINUTE;
		const { attempt, server } = timedMoodle(0, end);
		await attempt.load(0);
		await attempt.handIn();
		attempt.answer(1, 'q9:1_answer', '0');
		vi.setSystemTime(end - 1_000);
		const step = attempt.handIn();
		await Promise.resolve();
		await Promise.resolve();
		attempt.answer(1, 'q9:1_answer', '1');
		expect(await step).toEqual({ ok: true, overdue: false });
		expect(server.answers).toBe('0');
		expect(attempt.dirty).toBe(true);
		expect(attempt.saveState).toBe('pending');
	});

	it('goes on after a fast device ran out of time, and hands in at the real end', async () => {
		const end = Date.now();
		const { attempt, server, calls } = timedMoodle(-5 * MINUTE, end);
		await attempt.load(0);
		attempt.answer(1, 'q9:1_answer', '0');
		expect(await attempt.handIn()).toMatchObject({ ok: true, running: true });
		expect(server).toMatchObject({ answers: '0', state: 'inprogress' });
		expect(attempt.dirty).toBe(false);
		// The next save carries the sequence check Moodle has after that step.
		attempt.answer(1, 'q9:1_answer', '1');
		await attempt.flush();
		expect(server.answers).toBe('1');
		attempt.answer(1, 'q9:1_answer', '0');
		await vi.advanceTimersByTimeAsync(0);
		vi.setSystemTime(end + 5 * MINUTE + 1_000);
		calls.length = 0;
		expect(await attempt.handIn()).toEqual({ ok: true, overdue: false });
		expect(calls).toEqual(['step']);
		expect(server).toMatchObject({ answers: '0', state: 'finished' });
		expect(attempt.late).toBe(false);
	});

	it('learns nothing of the time from a request the device slept through', async () => {
		const { attempt, server } = timedMoodle(0, Date.now() + 10 * MINUTE);
		await attempt.load(0);
		server.back = 4 * MINUTE;
		expect(await attempt.handIn()).toMatchObject({ ok: true, running: true });
		expect(attempt.ahead).toBeUndefined();
		server.back = 0;
		attempt.answer(1, 'q9:1_answer', '1');
		await attempt.flush();
		expect(Math.abs(attempt.ahead ?? Infinity)).toBeLessThan(1_000);
	});

	it('has the last answers checked when it cannot know whether they came in time', async () => {
		const end = Date.now() + 5 * MINUTE;
		const { attempt, server } = timedMoodle(4 * MINUTE, end);
		await attempt.load(0);
		server.silent = true;
		expect(await attempt.handIn()).toMatchObject({ ok: true, running: true });
		attempt.answer(1, 'q9:1_answer', '1');
		// Two and a half minutes late by Moodle's clock, not yet the end by the device's.
		vi.setSystemTime(end - 1.5 * MINUTE);
		expect(await attempt.handIn()).toEqual({ ok: true, overdue: false });
		expect(server.answers).toBe('');
		expect(attempt.late).toBe(true);
	});

	it('asks again in a while when the clock cannot be learned', async () => {
		const end = Date.now();
		const { attempt, server } = timedMoodle(-5 * MINUTE, end);
		await attempt.load(0);
		server.silent = true;
		expect(await attempt.handIn()).toMatchObject({ ok: true, running: true });
		expect(end - attempt.now()).toBe(15_000);
		// That is a guess, until Moodle is asked again once it is over.
		expect(attempt.sure).toBe(false);
		server.silent = false;
		vi.setSystemTime(end + 16_000);
		await attempt.handIn();
		expect(attempt.sure).toBe(true);
	});

	it('brings the answers with a save on a slow device that does not know time is up', async () => {
		const { attempt, server, over, calls } = timedMoodle(
			5 * MINUTE,
			Date.now() + 5 * MINUTE + 10_000
		);
		await attempt.load(0);
		attempt.answer(1, 'q9:1_answer', '1');
		await vi.advanceTimersByTimeAsync(20_000);
		await attempt.flush();
		expect(calls).toEqual(['data', 'step']);
		expect(server).toMatchObject({ answers: '1', state: 'finished' });
		expect(over).toEqual([{ ok: true, overdue: false }]);
	});

	it('has the checks of the step it took ready for the hand-in at the real end', async () => {
		const end = Date.now();
		const { attempt, server, calls } = timedMoodle(-5 * MINUTE, end);
		await attempt.load(0);
		attempt.answer(1, 'q9:1_answer', '0');
		await attempt.handIn();
		attempt.answer(1, 'q9:1_answer', '1');
		vi.setSystemTime(end + 5 * MINUTE + 1_000);
		calls.length = 0;
		expect(await attempt.handIn()).toEqual({ ok: true, overdue: false });
		expect(calls).toEqual(['step']);
		expect(server).toMatchObject({ answers: '1', state: 'finished' });
	});

	describe.each(['autosubmit', 'autoabandon'] as const)(
		'about when time ends, in a quiz with %s',
		(handling) => {
			const asks = (calls: string[]) =>
				calls.filter((fn) => ['data', 'summary', 'save'].includes(fn));
			/** An attempt open since long ago, `left` ms before its end; questions take 5 s to arrive. */
			async function near(left: number) {
				const end = Date.now() + 10 * MINUTE;
				const moodle = timedMoodle(0, end, end, handling);
				await moodle.attempt.load(0);
				await moodle.attempt.handIn();
				await vi.advanceTimersByTimeAsync(end - moodle.attempt.now() - left);
				moodle.calls.length = 0;
				moodle.server.slow = { data: 5_000, summary: 5_000, save: 5_000 };
				return moodle;
			}

			it('a turned page isn’t asked for, and the answers go in at the end', async () => {
				const { attempt, server, calls } = await near(4_000);
				attempt.answer(1, 'q9:1_answer', '1');
				void attempt.load(1);
				await vi.advanceTimersByTimeAsync(4_100);
				expect(await attempt.handIn()).toEqual({ ok: true, overdue: false });
				await vi.advanceTimersByTimeAsync(20_000);
				expect(asks(calls)).toEqual([]);
				expect(server).toMatchObject({ answers: '1', state: 'finished' });
				expect(attempt.loading).toBe(false);
			});

			it('a turned page comes after all when the teacher moves the end', async () => {
				const { attempt, server, calls } = await near(4_000);
				server.extend(10 * MINUTE);
				void attempt.load(1);
				await vi.advanceTimersByTimeAsync(4_100);
				expect(asks(calls)).toEqual([]);
				expect(await attempt.handIn()).toMatchObject({ ok: true, running: true });
				await vi.advanceTimersByTimeAsync(10_000);
				expect(asks(calls)).toEqual(['data']);
				expect(attempt.loading).toBe(false);
				expect(server.state).toBe('inprogress');
			});

			it('a turned page nobody hands the attempt in for has it handed in', async () => {
				const { attempt, server, calls, over } = await near(4_000);
				void attempt.load(1);
				await vi.advanceTimersByTimeAsync(11_000);
				expect(calls).toEqual(['step']);
				expect(server.state).toBe('finished');
				expect(over).toEqual([{ ok: true, overdue: false }]);
				expect(attempt.loading).toBe(false);
			});

			it('an answer due to be saved then goes in at the end, with one changed after it', async () => {
				const { attempt, server, calls } = await near(65_000);
				attempt.answer(1, 'q9:1_answer', '0');
				await vi.advanceTimersByTimeAsync(63_000);
				attempt.answer(1, 'q9:1_answer', '1');
				await vi.advanceTimersByTimeAsync(2_100);
				expect(await attempt.handIn()).toEqual({ ok: true, overdue: false });
				expect(asks(calls)).toEqual([]);
				expect(server).toMatchObject({ answers: '1', state: 'finished' });
				expect(attempt.late).toBe(false);
			});

			it('the check before the submission asks for no summary, and the submission goes through', async () => {
				const { attempt, server, calls } = await near(5_000);
				attempt.answer(1, 'q9:1_answer', '1');
				expect(await attempt.check()).toMatchObject([{ slot: 1, answered: 'complete' }]);
				expect(await attempt.submit()).toEqual({ ok: true, overdue: false });
				await vi.advanceTimersByTimeAsync(10_000);
				expect(asks(calls)).toEqual([]);
				expect(server).toMatchObject({ answers: '1', state: 'finished' });
			});

			it.each([4_000, 9_000])(
				'nothing is asked where the clock comes only %i ms after a step in time',
				async (slow) => {
					const end = Date.now() + 3_000;
					const { attempt, server, calls } = timedMoodle(0, end, end, handling);
					await attempt.load(0);
					attempt.answer(1, 'q9:1_answer', '1');
					server.slow = { attempts: slow };
					calls.length = 0;
					const step = attempt.handIn();
					await vi.advanceTimersByTimeAsync(slow + 100);
					expect(await step).toMatchObject({ ok: true, running: true });
					expect([...asks(calls), ...calls.filter((fn) => fn === 'access')]).toEqual([]);
					expect(await attempt.handIn()).toEqual({ ok: true, overdue: false });
					expect(server).toMatchObject({ answers: '1', state: 'finished' });
				}
			);

			it('an answer changed after the check goes in at the end', async () => {
				const { attempt, server, calls } = await near(5_000);
				attempt.answer(1, 'q9:1_answer', '0');
				await attempt.check();
				attempt.answer(1, 'q9:1_answer', '1');
				await vi.advanceTimersByTimeAsync(5_100);
				expect(await attempt.handIn()).toEqual({ ok: true, overdue: false });
				expect(calls).toEqual(['step']);
				expect(server).toMatchObject({ answers: '1', state: 'finished' });
				expect(attempt.late).toBe(false);
			});

			it('a page turned leaves its answers to the hand-in', async () => {
				const { attempt, server, calls } = await near(3_000);
				attempt.answer(1, 'q9:1_answer', '1');
				void attempt.load(1);
				await vi.advanceTimersByTimeAsync(2_900);
				expect(calls).toEqual([]);
				expect(attempt.dirty).toBe(true);
				await vi.advanceTimersByTimeAsync(200);
				expect(await attempt.handIn()).toEqual({ ok: true, overdue: false });
				expect(server).toMatchObject({ answers: '1', state: 'finished' });
			});

			it('Moodle’s clock is learned without its questions', async () => {
				const end = Date.now() + 3_000;
				const { attempt, server, calls } = timedMoodle(0, end, end, handling);
				await attempt.load(0);
				server.slow = { data: 5_000, summary: 5_000, attempts: 1_000 };
				calls.length = 0;
				const step = attempt.handIn();
				await vi.advanceTimersByTimeAsync(6_000);
				expect(await step).toMatchObject({ ok: true, running: true });
				expect(attempt.sure).toBe(true);
				expect(asks(calls)).toEqual([]);
				expect(server.state).toBe('inprogress');
			});
		}
	);

	it('leaves it to the student after another window took a step, with time left', async () => {
		const { attempt, server, calls } = timedMoodle(0, Date.now() + 10 * MINUTE);
		await attempt.load(0);
		server.sequence = 2;
		attempt.answer(1, 'q9:1_answer', '1');
		calls.length = 0;
		await expect(attempt.flush()).rejects.toThrow();
		expect(calls.slice(0, 2)).toEqual(['step', 'step']);
		expect(attempt.saveState).toBe('error');
		expect(attempt.dirty).toBe(true);
		await attempt.resync();
		expect(server.answers).toBe('1');
		expect(attempt.dirty).toBe(false);
	});

	it('brings the answers again by itself after a hand-in whose answer was lost', async () => {
		const { attempt, server } = timedMoodle(0, Date.now() + 10 * MINUTE);
		await attempt.load(0);
		attempt.answer(1, 'q9:1_answer', '1');
		server.lost = true;
		await expect(attempt.flush()).rejects.toThrow();
		expect(server.answers).toBe('1');
		attempt.answer(1, 'q9:1_answer', '0');
		await attempt.flush();
		expect(server.answers).toBe('0');
		expect(attempt.dirty).toBe(false);
	});

	it('brings its answers with a save that arrives after the end', async () => {
		const end = Date.now() + 10 * MINUTE;
		const { attempt, server, calls, over } = timedMoodle(0, end);
		await attempt.load(0);
		await attempt.handIn();
		vi.setSystemTime(end - 3_000);
		attempt.answer(1, 'q9:1_answer', '1');
		server.travel = 5_000;
		calls.length = 0;
		await attempt.flush();
		expect(calls).toEqual(['step']);
		expect(server).toMatchObject({ answers: '1', state: 'finished' });
		expect(over).toEqual([{ ok: true, overdue: false }]);
	});

	it('finishes without them when a hand-in whose answer was lost had brought the answers', async () => {
		const end = Date.now() + 1_000;
		const { attempt, server, calls } = timedMoodle(0, end);
		await attempt.load(0);
		attempt.answer(1, 'q9:1_answer', '1');
		server.answers = '1';
		server.sequence = 2;
		vi.setSystemTime(end + 1_000);
		calls.length = 0;
		expect(await attempt.handIn()).toEqual({ ok: true, overdue: false });
		expect(calls).toEqual(['step', 'step']);
		expect(attempt.late).toBe(true);
	});
});
