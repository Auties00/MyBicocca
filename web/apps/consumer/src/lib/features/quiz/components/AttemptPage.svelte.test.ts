import { parseHTML } from 'linkedom';
import { flushSync, mount, unmount } from 'svelte';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import type { QueryCache } from '#lib/data/queryCache.ts';
import { DataFailure } from '#lib/data/errors.ts';
import { m } from '#lib/paraglide/messages.js';

/** What the page hands to the parts it draws, and where it went. */
const drawn = vi.hoisted(() => ({
	parts: {} as Record<string, Record<string, (...args: never[]) => unknown>>,
	went: [] as string[],
	said: [] as string[],
	url: new URL('https://app.test/quiz?page=0'),
	session: { current: undefined as object | undefined },
	network: { online: true },
	back: new Set<() => void>(),
	/** How many parts of the page keep the shell's offline note away. */
	notices: 0
}));
const part = vi.hoisted(() => (name: string) => ({
	default: (_: unknown, props: (typeof drawn.parts)[string]) => ((drawn.parts[name] = props), {})
}));
vi.mock('$app/navigation', () => ({
	beforeNavigate: () => undefined,
	goto: async (to: string) => void drawn.went.push(String(to))
}));
vi.mock('$app/state', () => ({ page: { url: drawn.url, state: {} } }));
vi.mock('#lib/data/session.svelte.ts', () => ({ session: drawn.session }));
vi.mock('#lib/data/network.svelte.ts', () => ({
	network: drawn.network,
	whenBack: (run: () => void) => (drawn.back.add(run), () => void drawn.back.delete(run))
}));
vi.mock('#lib/ui/pageChrome.svelte.ts', () => ({
	hasPageChrome: () => true,
	getPageChrome: () => ({
		holdOfflineNotice: () => (drawn.notices++, () => void drawn.notices--)
	})
}));
vi.mock('#lib/features/course/course.svelte.ts', () => ({
	getCourse: () => ({ id: 5, title: 'Reti', language: 'it', slot: 1, contents: { data: [] } })
}));
vi.mock('#lib/ui/toast.svelte.ts', () => ({
	toast: { show: ({ message }: { message: string }) => void drawn.said.push(message) }
}));
vi.mock('#lib/ui/Button.svelte', () => part('Button'));
vi.mock('#lib/ui/ConfirmDialog.svelte', () => part('ConfirmDialog'));
vi.mock('#lib/ui/EmptyState.svelte', () => part('EmptyState'));
vi.mock('#lib/ui/ErrorState.svelte', () => part('ErrorState'));
vi.mock('#lib/ui/media.ts', () => ({ expanded: { current: false } }));
vi.mock('#lib/ui/PullToRefresh.svelte', () => part('PullToRefresh'));
vi.mock('#lib/ui/Immersive.svelte', () => part('Immersive'));
vi.mock('#lib/ui/Overlay.svelte', () => part('Overlay'));
vi.mock('#lib/ui/Page.svelte', () => part('Page'));
vi.mock('#lib/ui/ProgressBar.svelte', () => part('ProgressBar'));
vi.mock('#lib/ui/Skeleton.svelte', () => part('Skeleton'));
vi.mock('#lib/features/course/components/TeacherHtml.svelte', () => part('TeacherHtml'));
vi.mock('#lib/ui/Card.svelte', () => part('Card'));
vi.mock('#lib/ui/Facts.svelte', () => part('Facts'));
vi.mock('#lib/ui/Meter.svelte', () => part('Meter'));
vi.mock('#lib/ui/PageHeader.svelte', () => part('PageHeader'));
vi.mock('#lib/ui/Stat.svelte', () => part('Stat'));
vi.mock('./AttemptList.svelte', () => part('AttemptList'));
vi.mock('./GradeFeedback.svelte', () => part('GradeFeedback'));
vi.mock('./QuizAction.svelte', () => part('QuizAction'));
vi.mock('./AttemptBar.svelte', () => part('AttemptBar'));
vi.mock('./AttemptDock.svelte', () => part('AttemptDock'));
vi.mock('./Navigator.svelte', () => part('Navigator'));
vi.mock('./NavigatorCard.svelte', () => part('NavigatorCard'));
vi.mock('./OverdueNotice.svelte', () => part('OverdueNotice'));
vi.mock('./Pager.svelte', () => part('Pager'));
vi.mock('./QuestionCard.svelte', () => part('QuestionCard'));
vi.mock('./SubmitDialog.svelte', () => part('SubmitDialog'));
vi.mock('./TimeUpDialog.svelte', () => part('TimeUpDialog'));

/** What the page is told of the connection. */
let online = $state(true);
Object.defineProperty(drawn.network, 'online', { get: () => online, set: (now) => (online = now) });

/** The one question of the quiz. */
const QUESTION = {
	slot: 1,
	type: 'multichoice',
	page: 0,
	questionNumber: '1',
	number: 1,
	html: '<div class="formulation"><div class="qtext">Domanda 1</div></div>',
	sequenceCheck: 1,
	flagged: false,
	state: 'todo',
	mark: null,
	maxMark: 1
};
const START = 1_800_000_000;
const END = START + 1000;
const GRACE = 600;
const now = () => Math.floor(Date.now() / 1000);

/**
 * One attempt, all its answers saved, by Moodle's source (4.5, mod/quiz/classes): `handle_if_time_expired`, which
 * the access rules, a page's questions and the summary run, abandons an overdue attempt once the grace period is over;
 * `process_attempt` takes its submission for `graceperiodmin`, a minute, more.
 */
class Moodle {
	state = 'inprogress';
	end = END;
	readonly asked: string[] = [];
	questions: object[] = [QUESTION];
	/** No submission gets through, as with the network gone for a moment. */
	unreached = false;
	/**
	 * The teacher has hidden the quiz: it is in no list any more, and all that is asked of it is refused, its
	 * submission too (lib/external/classes/external_api.php, `validate_context`; `require_login`).
	 */
	hidden = false;
	/**
	 * Its rules keep the student out here, as those of a quiz for a lab's network do at home: the list says
	 * nothing of its grace period, its questions are refused, and only `process_attempt` doesn't ask them.
	 */
	kept = false;
	/** When the quiz closes: from then on its rules keep everybody out, but for its grace period. */
	closes = 0;
	/** What becomes of an attempt nobody submits in time. */
	handling: 'graceperiod' | 'autosubmit' | 'autoabandon' = 'graceperiod';
	/** Questions whose answer gets lost, or never comes. */
	readonly failing = new Set<string>();
	readonly silent = new Set<string>();
	/** How many seconds a question takes to arrive, where that isn't at once. */
	readonly slow = new Map<string, number>();
	/** Since when it is overdue, and whether Moodle has worked out since then until when. */
	#overdueAt = END;
	#counted = false;
	#modified = START;
	/** @param ahead - How many seconds its clock is ahead of the device's. */
	constructor(readonly ahead = 0) {}

	#now = () => now() + this.ahead;

	#answer<T>(what: string, answer: () => T): Promise<T> {
		this.asked.push(what);
		if (this.silent.has(what)) return new Promise(() => undefined);
		const seconds = this.slow.get(what);
		const arrives = seconds
			? new Promise<void>((resolve) => setTimeout(resolve, seconds * 1000))
			: Promise.resolve();
		return arrives.then(() => {
			if (this.failing.has(what)) throw new DataFailure({ kind: 'offline' });
			if (!this.hidden || what === 'quizzes') return answer();
			throw new DataFailure({ kind: 'forbidden', service: 'moodle', code: 'requireloginerror' });
		});
	}
	#refuse(code: string): never {
		throw new DataFailure({
			kind: 'rejected',
			service: 'moodle',
			status: 200,
			code,
			message: code
		});
	}
	/** `quizaccess_openclosedate`, and `kept`: the list then leaves the quiz's settings out. */
	#keptOut(): boolean {
		const grace = this.handling === 'graceperiod' ? GRACE : 0;
		return this.kept || (this.closes > 0 && this.#now() > this.closes + grace);
	}
	/** `validate_attempt`, which its questions and their summary go through. */
	#validate(): void {
		this.#expire();
		if (this.#keptOut()) this.#refuse('attempterror');
		if (this.state === 'overdue') this.#refuse('stateoverdue');
		if (this.state !== 'inprogress') this.#refuse('attemptalreadyclosed');
	}
	#expire(): void {
		if (this.#now() < this.end) return;
		if (this.state === 'inprogress') {
			if (this.handling === 'graceperiod') this.#goOverdue();
			else this.state = this.handling === 'autosubmit' ? 'finished' : 'abandoned';
		} else if (this.state === 'overdue' && this.#now() >= this.end + GRACE)
			this.state = 'abandoned';
		else if (this.state === 'overdue') this.#counted = true;
	}
	/** `process_going_overdue`: until something asks again, its time to be checked is this very moment. */
	#goOverdue(): void {
		this.state = 'overdue';
		this.#overdueAt = this.#now();
	}
	#attempt = () => ({
		id: 71,
		attempt: 1,
		state: this.state,
		preview: 0,
		currentPage: 0,
		layout: '1,0',
		timeStart: START,
		timeFinish: 0,
		timeModified: this.state === 'overdue' ? this.#overdueAt : this.#modified,
		timeCheckState:
			this.state !== 'overdue' ? this.end : this.#counted ? this.end + GRACE : this.#overdueAt
	});

	quiz = {
		getQuizzesByCourses: () =>
			this.#answer('quizzes', () => ({
				quizzes: this.hidden
					? []
					: [
							{
								id: 7,
								name: 'Reti, prova 1',
								courseModule: 70,
								timeLimit: 1000,
								timeClose: this.closes,
								gracePeriod: this.#keptOut() ? null : GRACE,
								overdueHandling: this.#keptOut() ? null : this.handling,
								autoSavePeriod: 60
							}
						]
			})),
		getUserAttempts: () => this.#answer('attempts', () => ({ attempts: [this.#attempt()] })),
		getAttemptAccessInformation: () =>
			this.#answer('access', () => {
				this.#expire();
				return { endtime: this.end, preventNewAttemptReasons: [] };
			}),
		getAttemptData: () =>
			this.#answer('questions', () => {
				this.#validate();
				return { attempt: this.#attempt(), nextPage: -1, questions: this.questions, messages: [] };
			}),
		getUserBestGrade: () => this.#answer('grade', () => ({ hasGrade: false, grade: null })),
		getQuizAccessInformation: () =>
			this.#answer('quiz access', () => ({ canAttempt: true, preventAccessReasons: [] })),
		getAttemptSummary: () =>
			this.#answer('summary', () => {
				this.#validate();
				return { questions: [] };
			}),
		processAttempt: (_id: number, _auth: unknown, { finishAttempt }: { finishAttempt: boolean }) =>
			this.#answer(finishAttempt ? 'submission' : 'step', () => {
				if (finishAttempt && this.unreached) throw new DataFailure({ kind: 'offline' });
				if (this.state === 'finished' || this.state === 'abandoned') {
					this.#refuse('attemptalreadyclosed');
				}
				const timeUp = this.#now() > this.end - 2;
				if (this.handling !== 'graceperiod') {
					if (finishAttempt || timeUp) this.state = 'finished';
				} else if (timeUp && this.#now() > this.end + GRACE + 60) this.state = 'abandoned';
				else if (finishAttempt) this.state = 'finished';
				else if (timeUp) this.#goOverdue();
				if (this.state === 'inprogress') this.#modified = this.#now();
				return { state: this.state };
			})
	};
}

let cache: QueryCache;
let dom: ReturnType<typeof parseHTML>;
let component: object | undefined;

beforeAll(async () => {
	vi.useFakeTimers({
		toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date']
	});
	dom = parseHTML('<!doctype html><html><head></head><body></body></html>');
	Object.defineProperty(dom.document, 'visibilityState', { value: 'visible' });
	class Observer {
		observe() {}
		disconnect() {}
	}
	/** Svelte reads the getters of these off the prototype, where linkedom has none. */
	class PageNode {
		static [Symbol.hasInstance](value: unknown) {
			return value instanceof (dom.Node as unknown as new () => object);
		}
		get firstChild(): unknown {
			return this.firstChild;
		}
		get nextSibling(): unknown {
			return this.nextSibling;
		}
	}
	const globals = {
		window: dom,
		document: dom.document,
		Node: PageNode,
		Element: dom.Element,
		HTMLElement: dom.HTMLElement,
		HTMLMediaElement: class {},
		Text: dom.Text,
		Comment: dom.Comment,
		MutationObserver: Observer,
		ResizeObserver: Observer,
		getComputedStyle: () => ({ getPropertyValue: () => '' }),
		customElements: { get: () => undefined },
		requestAnimationFrame: () => 1,
		cancelAnimationFrame: () => undefined
	};
	for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
	({ cache } = await import('#lib/data/query.svelte.ts'));
	// Compiling them can take longer than a test may.
	await Promise.all([import('./AttemptPage.svelte'), import('./QuizPage.svelte')]);
}, 60_000);

afterEach(async () => {
	if (component) await unmount(component);
	component = undefined;
});
afterAll(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

/** Lets `seconds` pass for the page. */
async function pass(seconds: number) {
	for (let step = 0; step < seconds * 4; step++) {
		await vi.advanceTimersByTimeAsync(250);
		flushSync();
	}
}
/** A tab asleep until `seconds` after the attempt's end: its timers didn't run meanwhile. */
const wakeAt = (seconds: number) => vi.setSystemTime((END + seconds) * 1000);

const back = {
	'to the tab': () => dom.document.dispatchEvent(new dom.Event('visibilitychange')),
	online: () => drawn.back.forEach((run) => run())
};
const ways = Object.keys(back) as (keyof typeof back)[];

let account = 0;
/**
 * @param listed - The attempts are known already, as to a student who comes from the quiz's page.
 * @param again - By the student who opened one before, with what the app still knows.
 */
async function open(
	moodle: Moodle,
	seconds: number,
	listed = false,
	page: 'attempt' | 'quiz' = 'attempt',
	again = false
) {
	const { default: Page } =
		page === 'attempt' ? await import('./AttemptPage.svelte') : await import('./QuizPage.svelte');
	drawn.parts = {};
	drawn.went = [];
	drawn.said = [];
	wakeAt(seconds);
	drawn.session.current = {
		account: { id: `account-${again ? account : ++account}` },
		api: { moodle: (ask: (moodle: Moodle, auth: object) => unknown) => ask(moodle, {}) }
	};
	if (listed) {
		const { attemptsQuery, courseQuizzesQuery } = await import('../queries.ts');
		const scope = drawn.session.current as SessionScope;
		for (const known of [attemptsQuery(scope, 7), courseQuizzesQuery(scope, 5)]) {
			await cache.fetch(known.key, known.load as () => Promise<unknown>, { staleMs: 0 });
		}
	}
	component = mount(Page as typeof import('./AttemptPage.svelte').default, {
		target: dom.document.body as unknown as HTMLElement,
		props: { quizId: 7, attemptId: 71 }
	});
	flushSync();
	await pass(1);
}
/** The attempt, overdue for a while as the page opened. */
async function overdue() {
	const moodle = new Moodle();
	moodle.state = 'overdue';
	await open(moodle, 60);
	expect(drawn.parts.OverdueNotice).toBeDefined();
	return moodle;
}
/**
 * The attempt that ran out while the page was open, which so knows Moodle's clock; no submission of it
 * arrives until the student's own.
 */
async function ranOut(ahead = 0) {
	const moodle = new Moodle(ahead);
	await open(moodle, -20 - ahead);
	moodle.unreached = true;
	await pass(27);
	expect([moodle.state, drawn.parts.OverdueNotice === undefined]).toEqual(['overdue', false]);
	return moodle;
}
async function submit(moodle: Moodle) {
	moodle.unreached = false;
	await (drawn.parts.OverdueNotice.onsubmit() as Promise<void>).catch(() => undefined);
	await pass(1);
}

describe.each([
	// Moodle's clock isn't known there: the device's may be some minutes off.
	['opened overdue', overdue, 361],
	['run out on the page', ranOut, 90]
])('the page of an attempt %s', (_, begin, over) => {
	it.each(ways.flatMap((way) => [5, 55].map((seconds) => ({ way, seconds }))))(
		'back $way $seconds s after the grace period: nothing asked that has it abandoned, and the submission goes through',
		async ({ way, seconds }) => {
			const moodle = await begin();
			wakeAt(GRACE + seconds);
			moodle.asked.length = 0;
			back[way]();
			await pass(1);
			// All but the lists, and what hands it in.
			const harmless = ['attempts', 'quizzes', 'step', 'submission'];
			expect(moodle.asked.filter((what) => !harmless.includes(what))).toEqual([]);
			await submit(moodle);
			expect(moodle.state).toBe('finished');
			expect(drawn.went.at(-1)).toContain('/review');
		}
	);

	it.each(ways)('back %s before that, it takes a longer time from the teacher', async (way) => {
		const moodle = await begin();
		wakeAt(200);
		moodle.asked.length = 0;
		moodle.end += 900;
		back[way]();
		await pass(1);
		expect(moodle.asked).toContain('access');
		// What was the last minute isn't one any more.
		wakeAt(GRACE + 30);
		moodle.asked.length = 0;
		back[way]();
		await pass(1);
		expect(moodle.asked).toContain('access');
		expect(moodle.state).toBe('overdue');
	});

	it('holds nothing back once that minute is over', async () => {
		const moodle = await begin();
		wakeAt(GRACE + over);
		moodle.asked.length = 0;
		back.online();
		await pass(1);
		expect(moodle.asked).toContain('access');
		expect(moodle.state).toBe('abandoned');
	});

	it('nor after the submission', async () => {
		const moodle = await begin();
		wakeAt(GRACE + 5);
		await submit(moodle);
		expect(moodle.state).toBe('finished');
		await unmount(component!);
		component = undefined;
		const { attemptAccessQuery } = await import('../queries.ts');
		const { key, load } = attemptAccessQuery(drawn.session.current as SessionScope, 7, 71);
		moodle.asked.length = 0;
		await cache.fetch(key, load, { staleMs: 0 });
		expect(moodle.asked).toEqual(['access']);
	});
});

it.each(ways.flatMap((way) => [5, 30, 55].map((seconds) => ({ way, seconds }))))(
	'back $way $seconds s after the grace period from a sleep that began with time left: the submission goes through',
	async ({ way, seconds }) => {
		const moodle = new Moodle();
		await open(moodle, -200);
		// Moodle's cron came by meanwhile; the page hasn't looked at its clock yet.
		moodle.state = 'overdue';
		wakeAt(GRACE + seconds);
		moodle.asked.length = 0;
		back[way]();
		await pass(4);
		expect(moodle.asked).not.toContain('access');
		if (moodle.state === 'overdue') await submit(moodle);
		expect(moodle.state).toBe('finished');
	}
);

it.each([200, GRACE + 30])(
	'back %s s after the end from a sleep in which the teacher gave more time, the attempt goes on',
	async (seconds) => {
		const moodle = new Moodle();
		await open(moodle, -200);
		moodle.end += 1800;
		wakeAt(seconds);
		moodle.asked.length = 0;
		back.online();
		await pass(20);
		expect(moodle.asked).toContain('access');
		expect(moodle.state).toBe('inprogress');
		expect(drawn.parts.OverdueNotice).toBeUndefined();
	}
);

it.each([-240, 240])(
	'goes by Moodle’s clock, %s s ahead of the device’s, and asks once however often the student came back meanwhile',
	async (ahead) => {
		const moodle = await ranOut(ahead);
		const asked = async (seconds: number, times: number) => {
			wakeAt(seconds - ahead);
			moodle.asked.length = 0;
			for (let time = 0; time < times; time++) {
				for (const way of ways) back[way]();
				await pass(1);
			}
			await pass(5);
			return moodle.asked.filter((what) => what === 'access').length;
		};
		expect(await asked(GRACE - 60, 1)).toBe(1);
		expect(await asked(GRACE + 5, 3)).toBe(0);
		expect(await asked(GRACE + 30, 3)).toBe(0);
		expect(moodle.state).toBe('overdue');
		expect(await asked(GRACE + 90, 1)).toBe(1);
	}
);

describe('an attempt whose time ran out in a quiz with a grace period', () => {
	const until = (END + GRACE) * 1000;
	const sent = (moodle: Moodle) => moodle.asked.filter((what) => what === 'submission');
	/** What has Moodle look at the time, and close the attempt. */
	const closing = (moodle: Moodle) =>
		moodle.asked.filter((what) => ['access', 'questions', 'summary'].includes(what));
	const lists = [
		['known', true],
		['new', false]
	] as const;

	it.each([
		['in progress', 'inprogress', true],
		['in progress, not read before', 'inprogress', false],
		['overdue', 'overdue', true],
		['overdue, not read before', 'overdue', false]
	])(
		'opened only later, listed as %s: waits for the student, and says until when',
		async (_, state, listed) => {
			const moodle = new Moodle();
			moodle.state = state;
			await open(moodle, 60, listed);
			await pass(5);
			for (const way of ways) back[way]();
			await pass(5);
			expect(sent(moodle)).toEqual([]);
			expect(moodle.state).toBe('overdue');
			expect(drawn.parts.OverdueNotice.deadline).toBe(until);
			await submit(moodle);
			expect(moodle.state).toBe('finished');
			expect(drawn.went.at(-1)).toContain('/review');
		}
	);

	it('opened only later where the quiz’s rules keep the student out: not handed in by itself', async () => {
		const moodle = new Moodle();
		moodle.kept = true;
		await open(moodle, 60, true);
		await pass(5);
		for (const way of ways) back[way]();
		await pass(5);
		expect(sent(moodle)).toEqual([]);
		expect(moodle.state).toBe('overdue');
		expect(drawn.parts.OverdueNotice).toBeDefined();
	});

	describe.each(lists)(
		'in the minute after the last moment to submit it, the lists %s',
		(_, listed) => {
			it.each(['inprogress', 'overdue'])(
				'and the attempt %s: asks nothing that loses it, and the student’s submission goes through',
				async (state) => {
					const moodle = new Moodle();
					moodle.state = state;
					await open(moodle, GRACE + 30, listed);
					await pass(3);
					for (const way of ways) back[way]();
					await pass(3);
					expect([closing(moodle), sent(moodle), moodle.state]).toEqual([[], [], 'overdue']);
					// The time it would name is past.
					expect(drawn.parts.OverdueNotice.deadline).toBeNull();
					await submit(moodle);
					expect(moodle.state).toBe('finished');
					expect(drawn.went.at(-1)).toContain('/review');
				}
			);

			it('in a quiz that abandons late attempts: handed in at once', async () => {
				const moodle = new Moodle();
				moodle.handling = 'autoabandon';
				await open(moodle, 30, listed);
				await pass(3);
				expect([closing(moodle), moodle.state]).toEqual([[], 'finished']);
				expect(drawn.went.at(-1)).toContain('/review');
			});
		}
	);

	it.each(
		(['graceperiod', 'autoabandon', 'autosubmit'] as const).flatMap((handling) =>
			lists.map(([known, listed]) => ({ handling, known, listed }))
		)
	)(
		'with time left and a device clock that says otherwise, its questions come ($handling, lists $known)',
		async ({ handling, listed }) => {
			const moodle = new Moodle(-GRACE - 200);
			moodle.handling = handling;
			await open(moodle, GRACE + 30, listed);
			await pass(5);
			expect(moodle.state).toBe('inprogress');
			expect(drawn.parts.QuestionCard).toBeDefined();
			expect(drawn.parts.OverdueNotice).toBeUndefined();
		}
	);

	it.each(['failing', 'silent'] as const)(
		'%s lists don’t hold an attempt with time left back',
		async (how) => {
			const moodle = new Moodle();
			moodle[how].add('attempts').add('quizzes');
			await open(moodle, -400);
			await pass(3);
			expect(moodle.asked).toContain('questions');
			expect(moodle.state).toBe('inprogress');
		}
	);

	it('has Moodle say again how it stands when its questions are asked for once more', async () => {
		const moodle = new Moodle();
		moodle.handling = 'autoabandon';
		moodle.failing.add('questions');
		await open(moodle, -58, true);
		expect(closing(moodle)).toContain('questions');
		expect(moodle.state).toBe('inprogress');
		moodle.failing.clear();
		moodle.asked.length = 0;
		wakeAt(23);
		drawn.parts.ErrorState.onretry();
		await pass(1);
		expect([closing(moodle), moodle.state]).toEqual([[], 'finished']);
		expect(drawn.went.at(-1)).toContain('/review');
	});

	it('shows the notice on asking once more, where the quiz’s rules keep the student out', async () => {
		const moodle = new Moodle();
		moodle.kept = true;
		await open(moodle, -58, true);
		wakeAt(23);
		drawn.parts.ErrorState.onretry();
		await pass(1);
		expect(moodle.state).toBe('overdue');
		expect(drawn.parts.OverdueNotice).toBeDefined();
	});

	it('doesn’t take a guess at Moodle’s clock for its time', async () => {
		// Four minutes behind the device, which it can't be asked about.
		const moodle = new Moodle(-240);
		const { processAttempt } = moodle.quiz;
		moodle.quiz.processAttempt = (...step) => {
			moodle.failing.add('attempts');
			return processAttempt(...step);
		};
		await open(moodle, 5, true);
		expect(moodle.asked).toContain('questions');
		expect(moodle.failing).toContain('attempts');
		expect(moodle.state).toBe('inprogress');
		// Its last minute, and the submission doesn't arrive: what follows still can't lose it.
		moodle.unreached = true;
		moodle.asked.length = 0;
		wakeAt(240 + GRACE + 30);
		for (let times = 0; times < 2; times++) {
			back['to the tab']();
			await pass(1);
		}
		expect(sent(moodle)).toHaveLength(2);
		expect(closing(moodle)).toEqual([]);
		await submit(moodle);
		expect(moodle.state).toBe('finished');
	});

	it('silent lists don’t hold it back without a page in the address either', async () => {
		const moodle = new Moodle();
		moodle.silent.add('attempts').add('quizzes');
		drawn.url.searchParams.delete('page');
		try {
			await open(moodle, -400);
			expect(drawn.went).toEqual([]);
			await pass(3);
			expect(drawn.went.at(-1)).toContain('page=0');
		} finally {
			drawn.url.searchParams.set('page', '0');
		}
	});

	it.each(ways)(
		'asks for Moodle’s clock again on coming back %s, if it couldn’t before',
		async (way) => {
			const moodle = new Moodle();
			moodle.failing.add('step');
			await open(moodle, -400);
			await pass(2);
			moodle.failing.clear();
			const steps = () => moodle.asked.filter((what) => what === 'step').length;
			const before = steps();
			back[way]();
			await pass(1);
			expect(steps()).toBe(before + 1);
			// Known now.
			back[way]();
			await pass(1);
			expect(steps()).toBe(before + 1);
		}
	);

	it('says so when Moodle can’t be reached to tell how it stands, and asks again on retry', async () => {
		const moodle = new Moodle();
		moodle.failing.add('step');
		await open(moodle, GRACE + 30, true);
		await pass(3);
		expect(closing(moodle)).toEqual([]);
		expect(drawn.parts.ErrorState.message).toEqual(expect.any(String));
		moodle.failing.clear();
		drawn.parts.ErrorState.onretry();
		await pass(1);
		expect([closing(moodle), moodle.state]).toEqual([[], 'overdue']);
		expect(drawn.parts.OverdueNotice).toBeDefined();
	});

	it('is submitted once however often the student asks, and asks how it stands only after a refusal', async () => {
		const moodle = new Moodle();
		moodle.state = 'overdue';
		await open(moodle, GRACE + 30, true);
		wakeAt(GRACE + 61);
		moodle.asked.length = 0;
		const notice = drawn.parts.OverdueNotice;
		const tries = await Promise.allSettled([notice.onsubmit(), notice.onsubmit()]);
		for (const { reason } of tries as PromiseRejectedResult[]) {
			expect(reason).toMatchObject({ error: { code: 'notfinished', message: 'abandoned' } });
		}
		await pass(1);
		expect(moodle.asked[0]).toBe('submission');
		expect(sent(moodle)).toHaveLength(1);
		expect(moodle.asked).toContain('attempts');
		// The list leads on to the review, and what became of the attempt goes along.
		expect(drawn.went.at(-1)).toContain('/review');
		expect(drawn.said).toEqual([m.quiz_not_submitted()]);
	});

	describe.each(lists)('on the quiz’s page, the lists %s', (_, listed) => {
		it.each([
			['graceperiod', 'inprogress', GRACE + 30],
			['graceperiod', 'overdue', GRACE + 30],
			['autoabandon', 'inprogress', 30]
		] as const)(
			'its rules aren’t asked for where that loses it (%s, %s)',
			async (handling, state, at) => {
				const moodle = new Moodle();
				moodle.handling = handling;
				moodle.state = state;
				await open(moodle, at, listed, 'quiz');
				await pass(4);
				for (const way of ways) back[way]();
				await pass(2);
				expect(moodle.asked).toContain('attempts');
				expect([closing(moodle), moodle.state]).toEqual([[], state]);
			}
		);

		it('they are with time left, and no more on coming back after its end', async () => {
			const moodle = new Moodle();
			moodle.handling = 'autoabandon';
			await open(moodle, -400, listed, 'quiz');
			expect(closing(moodle)).toEqual(['access']);
			wakeAt(20);
			back['to the tab']();
			await pass(1);
			expect([closing(moodle), moodle.state]).toEqual([['access'], 'inprogress']);
		});
	});

	it.each(['failing', 'silent'] as const)(
		'%s lists don’t keep the quiz’s page from its rules',
		async (how) => {
			const moodle = new Moodle();
			moodle[how].add('attempts').add('quizzes');
			await open(moodle, -400, false, 'quiz');
			await pass(3);
			expect(moodle.asked).toContain('access');
		}
	);

	it('opened with time left on a device whose clock is fast: goes on', async () => {
		const moodle = new Moodle(-300);
		await open(moodle, 100, true);
		await pass(5);
		expect(moodle.state).toBe('inprogress');
		expect(drawn.parts.OverdueNotice).toBeUndefined();
	});

	it('open on the page as time runs out: handed in by itself', async () => {
		const moodle = new Moodle();
		await open(moodle, -20);
		await pass(27);
		expect(moodle.state).toBe('finished');
		expect(drawn.parts.OverdueNotice).toBeUndefined();
		expect(drawn.went.at(-1)).toContain('/review');
	});

	it('open on the page, and overdue for Moodle before the end known here: handed in by itself', async () => {
		const moodle = new Moodle();
		await open(moodle, -200);
		moodle.state = 'overdue';
		wakeAt(-100);
		back['to the tab']();
		await pass(2);
		expect(moodle.state).toBe('finished');
		expect(drawn.went.at(-1)).toContain('/review');
	});

	it.each(ways)('handed in once the student is back %s, if it did not arrive', async (way) => {
		const moodle = await ranOut();
		expect(drawn.parts.OverdueNotice.deadline).toBe(until);
		moodle.unreached = false;
		back[way]();
		await pass(1);
		expect(moodle.state).toBe('finished');
		expect(drawn.went.at(-1)).toContain('/review');
	});
});

describe('a quiz whose rules keep the student out meanwhile', () => {
	it('is still known to submit its attempts by itself once it has closed', async () => {
		const moodle = new Moodle();
		moodle.handling = 'autosubmit';
		moodle.closes = END;
		await open(moodle, -700, true, 'quiz');
		await unmount(component!);
		wakeAt(300);
		const { courseQuizzesQuery } = await import('../queries.ts');
		const lists = courseQuizzesQuery(drawn.session.current as SessionScope, 5);
		await cache.fetch(lists.key, lists.load, { staleMs: 0 });
		moodle.asked.length = 0;
		// Nobody had the attempt open as its time ran out: Moodle closes it once it is asked for its rules.
		await open(moodle, 400, false, 'quiz', true);
		await pass(4);
		expect(moodle.asked).toContain('access');
		expect(moodle.state).toBe('finished');
	});

	it('keeps saying until when an overdue attempt can be submitted', async () => {
		const moodle = await overdue();
		moodle.kept = true;
		expect(drawn.parts.OverdueNotice.deadline).toBe((END + GRACE) * 1000);
		const { courseQuizzesQuery } = await import('../queries.ts');
		await cache.refresh(courseQuizzesQuery(drawn.session.current as SessionScope, 5).key);
		await pass(1);
		expect(drawn.parts.OverdueNotice.deadline).toBe((END + GRACE) * 1000);
	});
});

describe('about when time ends, a question arrives late', () => {
	const late = (handling: Moodle['handling'], seconds: number) => {
		const moodle = new Moodle();
		moodle.handling = handling;
		for (const what of ['questions', 'summary', 'access']) moodle.slow.set(what, seconds);
		return moodle;
	};

	it.each(['graceperiod', 'autoabandon', 'autosubmit'] as const)(
		'opened a few seconds before: its questions aren’t asked for, and Moodle says how it stands (%s)',
		async (handling) => {
			const moodle = late(handling, 5);
			await open(moodle, -4, true);
			await pass(16);
			const closing = ['questions', 'summary', 'access'];
			const before = moodle.asked.slice(0, moodle.asked.lastIndexOf('step'));
			expect(before.filter((what) => closing.includes(what))).toEqual([]);
			expect(moodle.state).toBe(handling === 'graceperiod' ? 'overdue' : 'finished');
			if (handling === 'graceperiod') expect(drawn.parts.OverdueNotice).toBeDefined();
			else expect(drawn.went.at(-1)).toContain('/review');
		}
	);

	it('opened so close to it that Moodle’s clock is known only after it: they aren’t asked for either', async () => {
		const moodle = late('autoabandon', 1);
		const { processAttempt } = moodle.quiz;
		moodle.quiz.processAttempt = (...step) => {
			moodle.slow.set('attempts', 2.7);
			return processAttempt(...step);
		};
		await open(moodle, -2.3, true);
		await pass(12);
		expect(moodle.asked).not.toContain('questions');
		expect(moodle.state).toBe('finished');
	});

	it('opened just before it on a device that is wrong, with Moodle’s clock slow to answer: Moodle is asked again', async () => {
		const moodle = new Moodle(12);
		moodle.handling = 'autoabandon';
		moodle.slow.set('questions', 1.5);
		const { processAttempt } = moodle.quiz;
		moodle.quiz.processAttempt = (...step) => {
			moodle.slow.set('attempts', 10);
			return processAttempt(...step);
		};
		// Four seconds before the end by Moodle's clock.
		await open(moodle, -16, true);
		await pass(12);
		expect(moodle.asked).not.toContain('questions');
		expect(moodle.state).toBe('finished');
	});

	it('opened a little earlier: its questions come', async () => {
		const moodle = late('autoabandon', 1);
		await open(moodle, -20, true);
		await pass(4);
		expect(moodle.state).toBe('inprogress');
		expect(drawn.parts.QuestionCard).toBeDefined();
		await pass(18);
		expect(moodle.state).toBe('finished');
	});

	it('Moodle’s clock not answering doesn’t hold its questions back', async () => {
		const moodle = new Moodle();
		moodle.handling = 'autoabandon';
		const { processAttempt } = moodle.quiz;
		moodle.quiz.processAttempt = (...step) => {
			moodle.silent.add('attempts');
			return processAttempt(...step);
		};
		await open(moodle, -60, true);
		await pass(8);
		expect(moodle.asked).toContain('questions');
		expect(moodle.state).toBe('inprogress');
	});

	it.each(ways)('back %s a few seconds before: its rules aren’t asked for', async (way) => {
		const moodle = new Moodle();
		moodle.handling = 'autosubmit';
		await open(moodle, -100, true);
		moodle.slow.set('access', 5);
		wakeAt(-4);
		moodle.asked.length = 0;
		back[way]();
		await pass(3);
		expect(moodle.asked).not.toContain('access');
		await pass(8);
		expect(moodle.asked).toContain('step');
		expect(moodle.state).toBe('finished');
	});
});

it('a quiz the teacher hides meanwhile keeps its name and its end, and goes in once Moodle takes it', async () => {
	const moodle = new Moodle();
	await open(moodle, -700);
	const bar = () => drawn.parts.AttemptBar as unknown as { name: string; countdown: object | null };
	expect(bar().name).toBe('Reti, prova 1');
	expect(bar().countdown).not.toBeNull();
	moodle.hidden = true;
	moodle.asked.length = 0;
	// Later than the list of the course's quizzes counts as fresh.
	wakeAt(-60);
	back['to the tab']();
	await pass(1);
	expect(moodle.asked).toContain('quizzes');
	expect(bar().name).toBe('Reti, prova 1');
	expect(bar().countdown).not.toBeNull();
	await pass(62);
	const timeUp = () => drawn.parts.TimeUpDialog as unknown as { open: boolean; error?: string };
	expect(moodle.asked.filter((what) => what === 'step')).toHaveLength(1);
	expect(moodle.state).toBe('inprogress');
	expect([timeUp().open, timeUp().error]).toEqual([true, expect.any(String)]);

	moodle.hidden = false;
	drawn.parts.TimeUpDialog.onretry();
	await pass(1);
	expect(moodle.state).toBe('finished');
});

it('an attempt with time left asks for its rules each time the student comes back', async () => {
	const moodle = new Moodle();
	await open(moodle, -500);
	for (const way of ways) {
		moodle.asked.length = 0;
		back[way]();
		await pass(1);
		expect(moodle.asked).toContain('access');
	}
	expect(moodle.state).toBe('inprogress');
});

describe('offline', () => {
	const question = {
		slot: 1,
		type: 'multichoice',
		page: 0,
		questionNumber: '1',
		number: 1,
		html: `<div class="formulation"><input type="hidden" name="q9:1_:sequencecheck" value="1">
		<div class="qtext">Domanda</div><div class="answer">
		<div class="r0"><input type="radio" name="q9:1_answer" value="0"><label>A</label></div></div></div>`,
		sequenceCheck: 1,
		flagged: false,
		state: 'todo',
		mark: null,
		maxMark: 1
	};
	afterEach(() => (drawn.network.online = true));

	it('an attempt says it itself with nothing to save, and keeps the shell’s note away until it is left', async () => {
		drawn.network.online = false;
		const moodle = new Moodle();
		moodle.questions = [question];
		await open(moodle, -500);
		expect(drawn.notices).toBe(1);
		for (const name of ['AttemptBar', 'AttemptDock']) {
			expect(drawn.parts[name].saveState, name).toBe('offline');
		}
		expect(drawn.parts.QuestionCard.unsaved).toBe('offline');
		// Only trying tells whether there really is no connection.
		expect(drawn.parts.AttemptBar.finishDisabled).toBe(false);
		// The hand-in and the way out go by what really is saved.
		expect(drawn.parts.SubmitDialog.saveState).toBe('idle');
		await unmount(component!);
		component = undefined;
		expect(drawn.notices).toBe(0);
	});

	it('leaves it to the shell where nothing is answered any more', async () => {
		drawn.network.online = false;
		await overdue();
		expect(drawn.notices).toBe(0);
		expect(drawn.parts.AttemptBar.saveState).toBe('idle');
	});

	it.each([
		['with its questions on the page: said once more', false],
		['before they came: the shell’s to say, not again as they come', true]
	] as const)('back online %s', async (_, before) => {
		const moodle = new Moodle();
		moodle.questions = [question];
		if (before) moodle.failing.add('questions');
		drawn.network.online = false;
		await open(moodle, -500, true);
		drawn.network.online = true;
		back.online();
		await pass(1);
		if (before) {
			moodle.failing.delete('questions');
			drawn.parts.ErrorState.onretry();
			await pass(1);
		}
		expect(drawn.parts.QuestionCard).toBeDefined();
		const said = dom.document.querySelector('p.sr-only[role=status]')?.textContent;
		expect(said).toBe(before ? '' : m.shell_online());
	});

	it('says nothing of a connection back that it never said was gone', async () => {
		const moodle = new Moodle();
		moodle.questions = [question];
		await open(moodle, -500);
		back.online();
		await pass(1);
		expect(drawn.parts.QuestionCard).toBeDefined();
		expect(dom.document.querySelector('p.sr-only[role=status]')?.textContent).toBe('');
	});

	it('says that a save was refused only once the press under way has had its click', async () => {
		let refuse!: () => void;
		const moodle = new Moodle();
		moodle.questions = [question];
		const saveAttempt = vi.fn(
			() =>
				new Promise((_, reject) => {
					const code = 'submissionoutofsequencefriendlymessage';
					const failure = { kind: 'rejected', service: 'moodle', status: 200, code, message: code };
					refuse = () => reject(new DataFailure(failure as never));
				})
		);
		Object.assign(moodle.quiz, { saveAttempt });
		await open(moodle, -500);
		drawn.parts.QuestionCard.onanswer(...(['q9:1_answer', '0'] as never[]));
		for (let i = 0; i < 90 && saveAttempt.mock.calls.length === 0; i++) await pass(1);
		expect(saveAttempt).toHaveBeenCalledOnce();
		dom.dispatchEvent(new dom.Event('pointerdown'));
		refuse();
		await pass(0.5);
		expect(drawn.parts.ErrorState).toBeUndefined();
		dom.dispatchEvent(new dom.Event('click'));
		await pass(0.25);
		expect(drawn.parts.ErrorState.message).toBe(m.quiz_error_out_of_sequence());
	});

	it.each(['idle', 'pending', 'saving', 'saved', 'error', 'offline'] as const)(
		'comes before “%s”, which shows again once the connection is back',
		async (state) => {
			const { shownSaveState } = await import('../attempt.svelte.ts');
			expect(shownSaveState(state, false)).toBe('offline');
			expect(shownSaveState(state, true)).toBe(state);
		}
	);
});
