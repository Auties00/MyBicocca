import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import type {
	MoodleAttemptDataResponse,
	MoodleAttemptSummaryResponse,
	MoodleQuizAttempt,
	MoodleQuizQuestion
} from '@mybicocca/data-api/elearning';
import { DataFailure, toDataError, type DataError } from '#lib/data/errors.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { telemetry } from '#lib/telemetry/index.ts';
import { errorCode, isOutOfSequence } from './format.ts';
import { invalidateAttempts } from './queries.ts';
import {
	answered,
	parseQuestion,
	questionFields,
	toKeyValues,
	type Answered,
	type Question,
	type Response
} from './questions.ts';

/** Moodle's default autosave period, for a quiz whose own isn't known. */
const DEFAULT_AUTOSAVE_SECONDS = 60;
/** A flag is a deliberate click: it is saved almost at once, as Moodle's own page does. */
const FLAG_SAVE_MS = 1500;
/**
 * Moodle takes a submission's answers for a while after the end (a minute, unless the site says
 * otherwise), then finishes the attempt without them. From this late on the student checks.
 */
const LATE_MS = 10_000;
/** An answer that took longer, as on a phone that slept meanwhile, tells nothing of the time. */
const SOON_MS = 10_000;
/** This close to the end a save may arrive after it: it goes as a hand-in, which brings its answers. */
const NEAR_MS = 120_000;
/**
 * Asked anything of an attempt once its time is up, Moodle closes it: without the answers it doesn't
 * have yet, or for good where the quiz abandons late attempts. A question sent just before can arrive
 * just after, and Moodle's clock is known to within some seconds.
 */
const QUIET_BEFORE_MS = 8_000;
const QUIET_AFTER_MS = 5_000;
/** How long an attempt just opened waits for Moodle's clock. */
const CLOCK_WAIT_MS = 3_000;
/** How soon to hand in again after Moodle said time isn't up, for no reason known here. */
const ASK_AGAIN_MS = 15_000;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export type SaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error' | 'offline';

/**
 * What the attempt says of its saving. It follows the connection: `saveState` is `offline` only once a
 * save has failed for it. Offline comes before a failed save too, which can't be tried again until the
 * connection is back; then the state itself shows once more.
 */
export const shownSaveState = (state: SaveState, online: boolean): SaveState =>
	online ? state : 'offline';

/**
 * `overdue`: time ran out on a quiz with a grace period, and Moodle waits for the submission
 * instead of closing the attempt. `running`: by Moodle's clock there is time left, and the attempt
 * goes on with the answers saved.
 */
export type SubmitResult =
	{ ok: true; overdue: boolean; running?: boolean } | { ok: false; error: DataError };

/** A step Moodle took of an attempt: the state it is in since, and the request's times by the device. */
interface Step {
	state: string;
	sent: number;
	received: number;
}

/** A question as the navigator and the submit check show it. */
export interface NavItem {
	slot: number;
	number: string;
	/** 0-based. */
	page: number;
	answered: Answered;
	flagged: boolean;
}

/** What Moodle's own state says of an answer the page doesn't show. */
function answeredOf(question: MoodleQuizQuestion): Answered {
	if (question.state === 'todo') return 'empty';
	if (question.state === 'invalid') return 'partial';
	return 'complete';
}

interface Options {
	scope: () => SessionScope | undefined;
	courseId: number;
	quizId: number;
	attemptId: number;
	/** Seconds between autosaves; 0 turns autosaving off, as a site may. */
	autoSavePeriod: () => number | null;
	/** When the attempt ends, in epoch milliseconds; null when nothing ends it. */
	deadline: () => number | null;
	/** Asks Moodle for the end again: the teacher may have moved it. */
	renewDeadline?: () => Promise<void>;
	/** A save found time up by Moodle's clock, and so submitted the attempt. */
	onover?: (result: SubmitResult) => void;
}

/**
 * A running attempt: loads its pages, keeps the student's answers and flags, autosaves them, and
 * submits. Answers are saved before any page loads, so a load never races the save before it,
 * and every save sends the questions' hidden fields back as Moodle rendered them.
 */
export class AttemptSession {
	readonly #options: Options;

	/** The page shown, 0-based; the one loading while `loading`. */
	page = $state<number>();
	loading = $state(false);
	loadError = $state.raw<DataError>();
	data = $state.raw<MoodleAttemptDataResponse>();
	questions = $state.raw<Question[]>([]);

	readonly responses = new SvelteMap<number, Response>();
	readonly flags = new SvelteMap<number, boolean>();
	readonly #dirty = new SvelteSet<number>();
	/** Every question seen so far, by slot, for saving slots of other pages. */
	readonly #known: Record<number, Question> = {};

	saveState = $state<SaveState>('idle');
	saveError = $state.raw<DataError>();
	summary = $state.raw<MoodleAttemptSummaryResponse>();

	/** How far Moodle's clock is ahead of the device's, in milliseconds; undefined until known. */
	ahead = $state<number>();
	/** `ahead` was measured, not guessed. */
	#sure = false;
	/** Moodle took a step with some answers: the sequence checks known here are out of date. */
	#stale = false;

	/** The last submission's answers may have come too late for Moodle to take them. */
	late = false;
	/** Moodle has answered a submission, or a step, that it came too late and the attempt is lost. */
	abandoned = false;

	#saving = $state.raw<Promise<void> | null>(null);
	#timer: ReturnType<typeof setTimeout> | undefined;
	#due = 0;
	#loadToken = 0;

	constructor(options: Options) {
		this.#options = options;
	}

	#scope(): SessionScope {
		const scope = this.#options.scope();
		if (scope === undefined) {
			throw new DataFailure({ kind: 'auth', service: 'moodle', reason: 'reauth_required' });
		}
		return scope;
	}

	get attemptId(): number {
		return this.#options.attemptId;
	}

	/** Moodle took the submission and left the attempt in `state`, such as abandoned. */
	#notFinished(state: string): DataError {
		this.abandoned = state === 'abandoned';
		return {
			kind: 'rejected',
			service: 'moodle',
			status: 200,
			code: 'notfinished',
			message: state
		};
	}

	/** The attempt as the last loaded page described it. */
	get attempt(): MoodleQuizAttempt | undefined {
		return this.data?.attempt;
	}

	/** Some answers haven't reached Moodle; those on their way may still fail to. */
	get dirty(): boolean {
		return this.#dirty.size > 0 || this.#saving !== null;
	}

	/**
	 * With time up, Moodle closes the attempt at whatever it is asked about it but to submit, without
	 * the answers it doesn't have yet: until they are submitted, nothing else is sent. By the clock
	 * itself, for a phone that wakes after the end.
	 */
	get onlySubmits(): boolean {
		return this.dirty && this.#past(0);
	}

	/** Moodle's time, in epoch milliseconds, as far as it is known. */
	now(): number {
		return Date.now() + (this.ahead ?? 0);
	}

	/** Moodle's clock is known, not guessed. */
	get sure(): boolean {
		return this.#sure;
	}

	/** About when time ends, nothing is asked of the attempt: only steps are taken. */
	get closing(): boolean {
		return this.#mayEnd && !this.#past(QUIET_AFTER_MS);
	}

	/** A question sent now could arrive with time up. */
	get #mayEnd(): boolean {
		return this.#past(-QUIET_BEFORE_MS);
	}

	#past(ms: number): boolean {
		const deadline = this.#options.deadline();
		return deadline !== null && this.now() >= deadline + ms;
	}

	async load(page: number): Promise<void> {
		const token = ++this.#loadToken;
		this.page = page;
		this.loading = true;
		this.loadError = undefined;
		await this.flushTurning();
		if (this.onlySubmits) {
			if (token === this.#loadToken) this.loading = false;
			return;
		}
		if (this.data !== undefined) await this.#handedIn(token);
		if (token !== this.#loadToken) return;
		try {
			const data = await this.#scope().api.moodle((moodle, auth) =>
				moodle.quiz.getAttemptData(this.attemptId, page, auth, { preflightData: [] })
			);
			if (token !== this.#loadToken) return;
			const questions = data.questions.map(parseQuestion);
			for (const question of questions) {
				this.#known[question.slot] = question;
				if (!this.#dirty.has(question.slot)) {
					this.flags.set(question.slot, question.flagged);
					this.responses.delete(question.slot);
				}
			}
			this.data = data;
			this.questions = questions;
		} catch (error) {
			if (token === this.#loadToken) this.loadError = toDataError(error);
		} finally {
			if (token === this.#loadToken) this.loading = false;
		}
	}

	/**
	 * Saves the changed answers as a page is turned. About when time ends the hand-in brings them:
	 * after a step now, the sequence checks couldn't be asked for, and Moodle would refuse any later
	 * answer to these questions.
	 */
	async flushTurning(): Promise<void> {
		if (!this.closing) await this.flush().catch(() => undefined);
	}

	/**
	 * A page turned as time ends waits for the hand-in: its questions come only if the attempt then
	 * goes on. Hands it in where nobody else has.
	 */
	async #handedIn(token: number): Promise<void> {
		let asked = false;
		while (token === this.#loadToken && this.#mayEnd) {
			if (!asked && this.#past(QUIET_AFTER_MS) && this.#saving === null) {
				asked = true;
				const result = await this.handIn();
				if (result.ok && !result.running) this.#options.onover?.(result);
			} else await wait(1000);
		}
	}

	/**
	 * An attempt opened about when its time ends, before anything else is asked of it: an empty step
	 * has Moodle say how it stands. Its questions or its rules can have Moodle abandon an attempt that
	 * it still takes, and a step can't: with time up it hands the attempt in, with the answers Moodle
	 * has. None can be missing: the app keeps them only while the attempt is open. With time left the
	 * attempt goes on (`running`); with a few seconds left, Moodle is asked again once they are over.
	 */
	async arrive(): Promise<SubmitResult> {
		const token = ++this.#loadToken;
		this.loading = true;
		this.loadError = undefined;
		try {
			let step = await this.#step([], false);
			let unknown = 0;
			while (step.state === 'inprogress') {
				await Promise.race([this.#learnClock(step), wait(CLOCK_WAIT_MS)]);
				// The clock may be known only after the end, which then came since that step.
				const since = this.#sure && this.#past(0);
				// Without it, some seconds have passed: Moodle says once more that there is time left.
				if (!this.closing && !since && (this.#sure || unknown++ > 0)) {
					return { ok: true, overdue: false, running: true };
				}
				while (this.closing && !this.#past(0)) await wait(1000);
				if (token !== this.#loadToken) return { ok: true, overdue: false, running: true };
				step = await this.#step([], false);
			}
			const { state } = step;
			this.#ended();
			if (state === 'finished' || state === 'overdue') {
				return { ok: true, overdue: state === 'overdue' };
			}
			throw new DataFailure(this.#notFinished(state));
		} catch (error) {
			const failure = toDataError(error);
			if (errorCode(failure) === 'attemptalreadyclosed') this.#ended();
			this.loadError = failure;
			return { ok: false, error: failure };
		} finally {
			this.loading = false;
		}
	}

	answer(slot: number, name: string, value: string): void {
		this.responses.set(slot, { ...this.responses.get(slot), [name]: value });
		this.#touch(slot, this.#autosaveMs());
	}

	toggleFlag(slot: number): void {
		this.flags.set(slot, !this.flags.get(slot));
		this.#touch(slot, FLAG_SAVE_MS);
	}

	/** Whether a question of this page is answered, counting what hasn't been saved yet. */
	answered(question: Question): Answered {
		return answered(question, this.responses.get(question.slot) ?? {});
	}

	/**
	 * Every question of the attempt, descriptions left out: the shown page's as the student left
	 * them, the others as Moodle last reported them.
	 */
	get navItems(): NavItem[] {
		const source = this.summary?.questions ?? this.data?.questions ?? [];
		return source
			.filter((question) => question.type !== 'description' && question.number !== null)
			.map((question) => {
				const local = this.questions.find((candidate) => candidate.slot === question.slot);
				return {
					slot: question.slot,
					number: question.questionNumber || String(question.number),
					page: question.page,
					answered: local ? this.answered(local) : answeredOf(question),
					flagged: this.flags.get(question.slot) ?? question.flagged
				};
			});
	}

	#autosaveMs(): number | null {
		const period = this.#options.autoSavePeriod() ?? DEFAULT_AUTOSAVE_SECONDS;
		return period > 0 ? period * 1000 : null;
	}

	#touch(slot: number, delay: number | null): void {
		this.#dirty.add(slot);
		if (this.saveState !== 'offline' && this.saveState !== 'error') this.saveState = 'pending';
		if (delay === null) return;
		// The first change sets the time, as Moodle's autosave does; a flag only brings it closer.
		const due = Date.now() + delay;
		if (this.#timer !== undefined && this.#due <= due) return;
		clearTimeout(this.#timer);
		this.#due = due;
		this.#timer = setTimeout(() => {
			this.#timer = undefined;
			// About when time ends it goes in with the hand-in, as on turning a page.
			if (!this.closing) void this.flush().catch(() => undefined);
		}, delay);
	}

	#fields(slots: Iterable<number>): Record<string, string> {
		const fields: Record<string, string> = {};
		for (const slot of slots) {
			const question = this.#known[slot];
			if (question === undefined) continue;
			Object.assign(
				fields,
				questionFields(question, this.responses.get(slot) ?? {}, this.flags.get(slot))
			);
		}
		return fields;
	}

	/**
	 * Saves the changed answers now (Moodle's autosave, which adds no real step, so the sequence
	 * checks stay valid). Resolves once saved; rejects with the failure, keeping the changes. Once
	 * time is up it keeps them for the submission.
	 */
	flush(): Promise<void> {
		clearTimeout(this.#timer);
		this.#timer = undefined;
		if (this.#dirty.size === 0 || this.onlySubmits) return this.#saving ?? Promise.resolve();
		const unknown = this.ahead === undefined && this.#options.deadline() !== null;
		if (unknown || this.#past(-NEAR_MS)) return this.#saveInTime();
		const slots = [...this.#dirty];
		this.#dirty.clear();
		this.saveState = 'saving';
		return this.#queue(this.#save(this.#saving, slots));
	}

	/** Time may be up when it arrives: a plain save would then lose the answers. */
	async #saveInTime(): Promise<void> {
		this.saveState = 'saving';
		const result = await this.handIn();
		if (!result.ok) throw new DataFailure(result.error);
		if (!result.running) this.#options.onover?.(result);
		else if (this.saveError) throw new DataFailure(this.saveError);
	}

	/** Has the saves and the submission after `run` wait for it. */
	#queue(run: Promise<void>): Promise<void> {
		this.#saving = run;
		run.then(
			() => this.#settle(run),
			() => this.#settle(run)
		);
		return run;
	}

	async #save(previous: Promise<void> | null, slots: number[]): Promise<void> {
		await previous?.catch(() => undefined);
		if (this.#mayEnd) {
			// The end came while it waited: only the submission can bring these now.
			for (const slot of slots) this.#dirty.add(slot);
			this.saveState = 'pending';
			return;
		}
		try {
			// Moodle drops a save with an old sequence check, and says nothing.
			if (this.#stale) await this.#takeChecks();
			const data = toKeyValues(this.#fields(slots));
			await this.#scope().api.moodle((moodle, auth) =>
				moodle.quiz.saveAttempt(this.attemptId, data, auth, { preflightData: [] })
			);
			this.saveError = undefined;
			this.saveState = this.#dirty.size > 0 ? 'pending' : 'saved';
		} catch (error) {
			for (const slot of slots) this.#dirty.add(slot);
			this.saveError = toDataError(error);
			this.saveState = this.saveError.kind === 'offline' ? 'offline' : 'error';
			throw error;
		}
	}

	#settle(run: Promise<void>): void {
		if (this.#saving === run) this.#saving = null;
	}

	/** Every question's state and flag, for the navigator and the submit check. */
	async summarize(): Promise<MoodleAttemptSummaryResponse> {
		if (this.#mayEnd) {
			throw new DataFailure({
				kind: 'rejected',
				service: 'moodle',
				status: 200,
				code: 'stateoverdue',
				message: ''
			});
		}
		const summary = await this.#scope().api.moodle((moodle, auth) =>
			moodle.quiz.getAttemptSummary(this.attemptId, auth, { preflightData: [] })
		);
		this.summary = summary;
		return summary;
	}

	/**
	 * What the submit check lists: every question as Moodle has it once the answers are saved. About
	 * when time ends, as far as it is known here, and the submission brings the answers.
	 */
	async check(): Promise<NavItem[]> {
		if (!this.closing) await this.flush();
		if (this.onlySubmits || !this.#mayEnd) await this.summarize();
		return this.navItems;
	}

	/**
	 * After Moodle refused a save as out of sequence (the attempt moved on in another window):
	 * takes the sequence checks Moodle has now and saves again, keeping the student's answers.
	 */
	async resync(): Promise<void> {
		await this.#takeChecks();
		this.questions = this.questions.map((question) => this.#known[question.slot] ?? question);
		await this.flush();
	}

	async #takeChecks(): Promise<void> {
		const summary = await this.summarize();
		for (const { slot, sequenceCheck } of summary.questions) {
			const question = this.#known[slot];
			if (question === undefined || question.prefix === null || sequenceCheck === null) continue;
			this.#known[slot] = {
				...question,
				fields: { ...question.fields, [`${question.prefix}:sequencecheck`]: String(sequenceCheck) }
			};
		}
		this.#stale = false;
	}

	/**
	 * Sends the answers not saved yet as a turned page of Moodle's own does, for Moodle's clock to
	 * decide: with time left it saves them and the attempt goes on (`running`); with time up it
	 * submits the attempt with them.
	 */
	async handIn(): Promise<SubmitResult> {
		const result = this.#handIn(this.#saving);
		// Settled before anyone goes on: until then it counts as on its way.
		await this.#queue(result.then(() => undefined));
		return result;
	}

	async #handIn(previous: Promise<void> | null): Promise<SubmitResult> {
		clearTimeout(this.#timer);
		this.#timer = undefined;
		await previous?.catch(() => undefined);
		const slots = [...this.#dirty];
		this.#dirty.clear();
		const keep = () => {
			for (const slot of slots) this.#dirty.add(slot);
		};
		try {
			let refused: DataError | undefined;
			let step: Step;
			try {
				step = await this.#step(slots, false);
			} catch (error) {
				const failure = toDataError(error);
				if (!isOutOfSequence(failure)) {
					// Moodle may have taken the step all the same.
					this.#stale ||= slots.length > 0;
					throw error;
				}
				/* The checks can only be asked for with time left, or Moodle closes the attempt: a step
				   without answers tells. */
				step = await this.#step([], false);
				refused = failure;
				if (this.#stale && step.state === 'inprogress' && !this.#mayEnd) {
					await this.#takeChecks();
					step = await this.#step(slots, false);
					refused = undefined;
				}
			}
			if (step.state === 'inprogress') {
				this.saveError = refused;
				if (refused) {
					// Another window moved the attempt on: whose answers stay is the student's choice.
					keep();
					this.saveState = 'error';
				} else if (slots.length > 0) {
					this.#stale = true;
					this.saveState = this.#dirty.size > 0 ? 'pending' : 'saved';
				}
				if (this.ahead === undefined || this.#past(0)) await this.#learnClock(step);
				// Now, as at the end it is too late to ask.
				if (this.#stale && !this.#mayEnd) await this.#takeChecks().catch(() => undefined);
				return { ok: true, overdue: false, running: true };
			}
			if (step.state === 'finished' || step.state === 'overdue') {
				// By a clock not known, nothing says that these came in time.
				const late = !this.#sure || this.#past(LATE_MS);
				this.late = refused !== undefined || (slots.length > 0 && late);
				// An answer given while the step was on its way isn't among those taken.
				this.saveState = this.#dirty.size > 0 ? 'pending' : 'saved';
			}
			// It has the answers, and waits for the attempt's own submission.
			if (step.state === 'overdue') step = await this.#step([], true).catch(() => step);
			this.#ended();
			if (step.state === 'finished') return { ok: true, overdue: false };
			if (step.state === 'overdue') return { ok: true, overdue: true };
			throw new DataFailure(this.#notFinished(step.state));
		} catch (error) {
			keep();
			const failure = toDataError(error);
			if (errorCode(failure) === 'attemptalreadyclosed') this.#ended();
			if (slots.length > 0) {
				this.saveError = failure;
				this.saveState = failure.kind === 'offline' ? 'offline' : 'error';
			}
			return { ok: false, error: failure };
		}
	}

	/** What the app holds of the attempt is out of date; asked for again any sooner, Moodle closes it. */
	#ended(): void {
		const scope = this.#options.scope();
		if (scope !== undefined) {
			invalidateAttempts(scope, this.#options.courseId, this.#options.quizId);
		}
		this.#dropLoad();
	}

	/** The attempt is over: a page still to come is needed no more. */
	#dropLoad(): void {
		this.#loadToken++;
		this.loading = false;
	}

	/** Takes a step of the attempt with `slots`. */
	async #step(slots: number[], finishAttempt: boolean): Promise<Step> {
		const sent = Date.now();
		const { state } = await this.#scope().api.moodle((moodle, auth) =>
			moodle.quiz.processAttempt(this.attemptId, auth, {
				data: toKeyValues(this.#fields(slots)),
				finishAttempt,
				timeUp: false,
				preflightData: []
			})
		);
		return { state, sent, received: Date.now() };
	}

	/**
	 * Moodle's clock, by when the list says it took `step`: asking for the list can't close the
	 * attempt. Moodle has just said that time isn't up, so afterwards it isn't here either: nothing
	 * would be sent any more.
	 */
	async #learnClock({ sent, received }: Step): Promise<void> {
		const before = this.ahead;
		const wasSure = this.#sure;
		const wasPast = this.#past(0);
		let ahead: number | undefined;
		try {
			const { attempts } = await this.#scope().api.moodle((moodle, auth) =>
				moodle.quiz.getUserAttempts(this.#options.quizId, auth, { status: 'unfinished' })
			);
			const modified = attempts.find(({ id }) => id === this.attemptId)?.timeModified;
			if (modified && received - sent < SOON_MS) {
				ahead = modified * 1000 + 500 - (sent + received) / 2;
			}
		} catch {
			// Not known this time.
		}
		this.ahead = ahead ?? before;
		this.#sure = ahead !== undefined || wasSure;
		// A clock learned anew can stand just before an end that has moved.
		if (!wasPast && !this.#past(0)) return;
		const deadline = this.#options.deadline();
		// Moodle took the step before the end, which came only since: no other end is to be learned.
		const taken = (sent + received) / 2 + (ahead ?? Infinity);
		if (deadline !== null && taken < deadline - 1000) return;
		this.#askAgainSoon();
		await this.#options.renewDeadline?.().catch(() => undefined);
		if (ahead === undefined && this.#options.deadline() === deadline) return;
		this.ahead = ahead ?? before;
		this.#sure = ahead !== undefined || wasSure;
		if (this.#past(0)) this.#askAgainSoon();
	}

	#askAgainSoon(): void {
		const deadline = this.#options.deadline();
		if (deadline === null) return;
		this.ahead = deadline - ASK_AGAIN_MS - Date.now();
		this.#sure = false;
	}

	/** Submits the attempt for good, time left or not, with the answers not saved yet. */
	async submit(): Promise<SubmitResult> {
		const span = telemetry.start('quiz_submit');
		const result = await this.#submit();
		span.stop(result.ok ? 'ok' : result.error.kind);
		return result;
	}

	/** {@link submit}'s steps, untimed. */
	async #submit(): Promise<SubmitResult> {
		clearTimeout(this.#timer);
		await this.#saving?.catch(() => undefined);
		const slots = [...this.#dirty];
		const { courseId, quizId } = this.#options;
		const scope = this.#options.scope();
		try {
			if (scope === undefined)
				throw new DataFailure({ kind: 'auth', service: 'moodle', reason: 'reauth_required' });
			if (this.#stale && !this.#mayEnd) await this.#takeChecks();
			const result = await scope.api.moodle((moodle, auth) =>
				moodle.quiz.processAttempt(this.attemptId, auth, {
					data: toKeyValues(this.#fields(slots)),
					finishAttempt: true,
					timeUp: false,
					preflightData: []
				})
			);
			// Moodle abandons an attempt without the answers sent.
			if (result.state !== 'abandoned') {
				this.#dirty.clear();
				this.saveState = 'saved';
			}
			this.#dropLoad();
			if (result.state === 'finished') return { ok: true, overdue: false };
			if (result.state === 'overdue') return { ok: true, overdue: true };
			return { ok: false, error: this.#notFinished(result.state) };
		} catch (error) {
			return { ok: false, error: toDataError(error) };
		} finally {
			this.late = slots.length > 0 && this.#past(LATE_MS);
			if (scope !== undefined) invalidateAttempts(scope, courseId, quizId);
		}
	}

	dispose(): void {
		clearTimeout(this.#timer);
		this.#loadToken++;
	}
}
