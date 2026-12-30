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
	url: new URL('https://app.test/quiz?page=0'),
	session: { current: undefined as object | undefined },
	network: { online: true },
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
vi.mock('#lib/data/network.svelte.ts', () => ({ network: drawn.network }));
vi.mock('#lib/ui/pageChrome.svelte.ts', () => ({
	hasPageChrome: () => true,
	getPageChrome: () => ({
		holdOfflineNotice: () => (drawn.notices++, () => void drawn.notices--)
	})
}));
vi.mock('#lib/features/course/course.svelte.ts', () => ({
	getCourse: () => ({ id: 5, title: 'Reti', language: 'it', slot: 1 })
}));
vi.mock('#lib/ui/toast.svelte.ts', () => ({ toast: { show: () => undefined } }));
vi.mock('#lib/ui/Button.svelte', () => part('Button'));
vi.mock('#lib/ui/ConfirmDialog.svelte', () => part('ConfirmDialog'));
vi.mock('#lib/ui/EmptyState.svelte', () => part('EmptyState'));
vi.mock('#lib/ui/ErrorState.svelte', () => part('ErrorState'));
vi.mock('#lib/ui/Immersive.svelte', () => part('Immersive'));
vi.mock('#lib/ui/Overlay.svelte', () => part('Overlay'));
vi.mock('#lib/ui/ProgressBar.svelte', () => part('ProgressBar'));
vi.mock('#lib/ui/Skeleton.svelte', () => part('Skeleton'));
vi.mock('./AttemptBar.svelte', () => part('AttemptBar'));
vi.mock('./AttemptDock.svelte', () => part('AttemptDock'));
vi.mock('./Navigator.svelte', () => part('Navigator'));
vi.mock('./NavigatorCard.svelte', () => part('NavigatorCard'));
vi.mock('./OverdueNotice.svelte', () => part('OverdueNotice'));
vi.mock('./Pager.svelte', () => part('Pager'));
vi.mock('./QuestionCard.svelte', () => part('QuestionCard'));
vi.mock('./SubmitDialog.svelte', () => part('SubmitDialog'));
vi.mock('./TimeUpDialog.svelte', () => part('TimeUpDialog'));

const START = 1_800_000_000;
const END = START + 1000;
const GRACE = 600;
const now = () => Math.floor(Date.now() / 1000);

/**
 * One attempt, all its answers saved, by Moodle's source (4.5, mod/quiz/classes): `handle_if_time_expired`, which
 * the access rules and a page's questions run, abandons an overdue attempt once the grace period is over;
 * `process_attempt` takes its submission for `graceperiodmin`, a minute, more.
 */
class Moodle {
	state = 'inprogress';
	end = END;
	readonly asked: string[] = [];
	questions: object[] = [];
	/** No submission gets through, as with the network gone for a moment. */
	unreached = false;
	/**
	 * The teacher has hidden the quiz: it is in no list any more, and all that is asked of it is refused, its
	 * submission too (lib/external/classes/external_api.php, `validate_context`; `require_login`).
	 */
	hidden = false;
	/** @param ahead - How many seconds its clock is ahead of the device's. */
	constructor(readonly ahead = 0) {}

	#now = () => now() + this.ahead;

	#answer<T>(what: string, answer: () => T): Promise<T> {
		this.asked.push(what);
		return Promise.resolve().then(() => {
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
	#expire(): void {
		if (this.#now() < this.end) return;
		if (this.state === 'inprogress') this.state = 'overdue';
		else if (this.state === 'overdue' && this.#now() >= this.end + GRACE) this.state = 'abandoned';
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
		timeModified: this.#now(),
		timeCheckState: this.state === 'overdue' ? this.end + GRACE : this.end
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
								gracePeriod: GRACE,
								overdueHandling: 'graceperiod',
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
				this.#expire();
				if (this.state === 'overdue') this.#refuse('stateoverdue');
				if (this.state !== 'inprogress') this.#refuse('attemptalreadyclosed');
				return { attempt: this.#attempt(), nextPage: -1, questions: this.questions, messages: [] };
			}),
		getAttemptSummary: () => this.#answer('summary', () => ({ questions: [] })),
		processAttempt: (_id: number, _auth: unknown, { finishAttempt }: { finishAttempt: boolean }) =>
			this.#answer(finishAttempt ? 'submission' : 'step', () => {
				if (finishAttempt && this.unreached) throw new DataFailure({ kind: 'offline' });
				if (this.state === 'finished' || this.state === 'abandoned') {
					this.#refuse('attemptalreadyclosed');
				}
				const timeUp = this.#now() > this.end - 2;
				if (timeUp && this.#now() > this.end + GRACE + 60) this.state = 'abandoned';
				else if (finishAttempt) this.state = 'finished';
				else if (timeUp) this.state = 'overdue';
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
	online: () => dom.window.dispatchEvent(new dom.Event('online'))
};
const ways = Object.keys(back) as (keyof typeof back)[];

let account = 0;
async function open(moodle: Moodle, seconds: number) {
	const { default: AttemptPage } = await import('./AttemptPage.svelte');
	drawn.parts = {};
	drawn.went = [];
	wakeAt(seconds);
	drawn.session.current = {
		account: { id: `account-${++account}` },
		api: { moodle: (ask: (moodle: Moodle, auth: object) => unknown) => ask(moodle, {}) }
	};
	component = mount(AttemptPage, {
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
/** The attempt that ran out while the page was open, which so knows Moodle's clock; its submission didn't arrive. */
async function ranOut(ahead = 0) {
	const moodle = new Moodle(ahead);
	await open(moodle, -5 - ahead);
	moodle.unreached = true;
	await pass(12);
	moodle.unreached = false;
	expect([moodle.state, drawn.parts.OverdueNotice === undefined]).toEqual(['overdue', false]);
	return moodle;
}
async function submit() {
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
			expect(moodle.asked.filter((what) => what !== 'attempts' && what !== 'quizzes')).toEqual([]);
			await submit();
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
		await submit();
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
		if (moodle.state === 'overdue') await submit();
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
		expect(drawn.parts.AttemptBar.finishDisabled).toBe(true);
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
		const { getAttemptData } = moodle.quiz;
		if (before) {
			moodle.quiz.getAttemptData = () => Promise.reject(new DataFailure({ kind: 'offline' }));
		}
		await open(moodle, -500);
		dom.window.dispatchEvent(new dom.Event('offline'));
		back.online();
		await pass(1);
		if (before) {
			moodle.quiz.getAttemptData = getAttemptData;
			drawn.parts.ErrorState.onretry();
			await pass(1);
		}
		expect(drawn.parts.QuestionCard).toBeDefined();
		const said = dom.document.querySelector('p.sr-only[role=status]')?.textContent;
		expect(said).toBe(before ? '' : m.shell_online());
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
