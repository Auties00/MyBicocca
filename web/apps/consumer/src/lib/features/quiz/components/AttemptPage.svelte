<script lang="ts">
	import type { MoodleQuiz } from '@mybicocca/data-api/elearning';
	import { tick, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import IconArrowSquareOut from '~icons/ph/arrow-square-out';
	import IconLockKey from '~icons/ph/lock-key-duotone';
	import IconPaperPlane from '~icons/ph/paper-plane-tilt';
	import type { DataError } from '#lib/data/errors.ts';
	import { network, whenBack } from '#lib/data/network.svelte.ts';
	import { query, type QueryOptions } from '#lib/data/query.svelte.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { displayName } from '#lib/features/course/content.ts';
	import { getCourse } from '#lib/features/course/course.svelte.ts';
	import { formatClockLong } from '#lib/features/course/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import Immersive from '#lib/ui/Immersive.svelte';
	import { LoadingGate } from '#lib/ui/loadingGate.svelte.ts';
	import Overlay from '#lib/ui/Overlay.svelte';
	import { getPageChrome, hasPageChrome } from '#lib/ui/pageChrome.svelte.ts';
	import ProgressBar from '#lib/ui/ProgressBar.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import { steady } from '#lib/ui/steady.svelte.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { AttemptSession, shownSaveState, type NavItem } from '../attempt.svelte.ts';
	import { AttemptClock } from '../clock.svelte.ts';
	import { AttemptEnding } from '../ending.svelte.ts';
	import { errorCode, isOutOfSequence, quizErrorMessage } from '../format.ts';
	import { moodleAttemptUrl, quizPath } from '../links.ts';
	import {
		asksCheck,
		attemptDeadline,
		isOpenAttempt,
		lostByAsking,
		mayBeOver,
		pageCount,
		submitBy,
		submitsByItself,
		type AttemptAccess,
		type TimerPhase
	} from '../model.ts';
	import {
		attemptDepth,
		leaveAttempt,
		LeaveGuard,
		pushAttemptPage,
		replaceAttemptPage
	} from '../navigation.svelte.ts';
	import { attemptAccessQuery, attemptsQuery, courseQuizzesQuery, heldWhile } from '../queries.ts';
	import { questionKey } from '../questions.ts';
	import { SubmitCheck } from '../submit.svelte.ts';
	import AttemptBar from './AttemptBar.svelte';
	import AttemptDock from './AttemptDock.svelte';
	import Navigator from './Navigator.svelte';
	import NavigatorCard from './NavigatorCard.svelte';
	import OverdueNotice from './OverdueNotice.svelte';
	import Pager from './Pager.svelte';
	import QuestionCard from './QuestionCard.svelte';
	import SubmitDialog from './SubmitDialog.svelte';
	import TimeUpDialog from './TimeUpDialog.svelte';

	interface Props {
		quizId: number;
		attemptId: number;
	}

	let { quizId, attemptId }: Props = $props();

	/** Time warnings stay long enough to be read mid-question. */
	const WARNING_MS = 10_000;
	/** How long the questions wait for the lists, which say whether the attempt's time is up. */
	const LISTS_MS = 3000;

	const course = getCourse();
	/** The quiz as last listed: hidden by the teacher meanwhile, its name and its time still count. */
	let listedQuiz: MoodleQuiz | undefined;
	const quizzes = query(() => session.current && courseQuizzesQuery(session.current, course.id));
	const attempts = query(() => session.current && held(attemptsQuery(session.current, quizId)));
	const quiz = $derived.by(() => {
		const found = quizzes.data?.quizzes.find((candidate) => candidate.id === quizId);
		return (listedQuiz = found ?? listedQuiz);
	});
	const listed = $derived(attempts.data?.attempts.find((candidate) => candidate.id === attemptId));
	const name = $derived(quiz ? displayName(quiz.name, course.language) || quiz.name : undefined);

	const ids = untrack(() => ({ courseId: course.id, quizId, attemptId }));
	const attempt: AttemptSession = new AttemptSession({
		...ids,
		scope: () => session.current,
		autoSavePeriod: () => quiz?.autoSavePeriod ?? null,
		deadline: () => deadline,
		renewDeadline: async () => {
			// Moodle has just said that the attempt goes on: asking can't close it.
			goesOn = true;
			await access.refresh().finally(() => (goesOn = false));
		},
		onover: (result) => ending.settle(result)
	});
	let goesOn = false;
	let gone = false;
	$effect(() => () => {
		gone = true;
		attempt.dispose();
	});

	const requested = $derived.by(() => {
		const raw = page.url.searchParams.get('page');
		const value = raw === null ? Number.NaN : Number(raw);
		return Number.isInteger(value) && value >= 0 ? value : undefined;
	});
	const depth = $derived(attemptDepth(page.state));
	const sequential = $derived(quiz?.navMethod === 'sequential');
	const record = $derived(attempt.attempt ?? listed);
	const total = $derived(pageCount(record?.layout ?? null));
	const current = $derived(attempt.page ?? requested ?? 0);
	const last = $derived(attempt.data?.nextPage === -1);
	const busy = $derived(attempt.loading);
	/*
	 * Moodle gave its questions, so there was time left: the end hands it in by itself. An attempt
	 * opened only later, within the grace period, waits for the student.
	 */
	const opened = $derived(attempt.data !== undefined);

	let navigatorOpen = $state(false);

	/**
	 * `options`, whose reloads (on focus, on reconnecting) give back the answer there is while
	 * nothing but the submission may be sent: while answers wait for it, and where `lost` says so.
	 */
	function held<T>(
		options: QueryOptions<T>,
		lost: (data: T | undefined) => boolean = () => false
	): QueryOptions<T> {
		return heldWhile(options, (data) => (data !== undefined && attempt.onlySubmits) || lost(data));
	}

	const ending: AttemptEnding = new AttemptEnding({
		submit: () => attempt.submit(),
		handIn: () => attempt.handIn(),
		goesOn: () => clock.again(),
		interrupt: () => {
			guard.open = false;
			submitCheck.close();
			navigatorOpen = false;
		},
		leave: (to) => {
			guard.release();
			/*
			 * These answers may not have arrived. A submission that went well (`saved`) can leave a save
			 * of the same ones on its way.
			 */
			const closed = attempt.dirty && attempt.saveState !== 'saved';
			if (to === 'review' && (attempt.abandoned || attempt.late || closed)) {
				const message = attempt.abandoned
					? m.quiz_not_submitted()
					: attempt.late
						? m.quiz_late_check()
						: m.quiz_closed_check();
				toast.show({ message, tone: 'warning', duration: WARNING_MS });
			}
			void leaveAttempt(ids, to, depth);
		}
	});
	const submitCheck = new SubmitCheck({
		prepare: () => attempt.check(),
		submit: () => ending.submit()
	});
	/**
	 * Whether the attempt's rules or questions could have Moodle close it before its answers are in, or
	 * abandon it, by the lists or `rules`.
	 */
	const lost = (rules: Pick<AttemptAccess, 'endtime'> | undefined) =>
		!goesOn &&
		(attempt.closing ||
			(listed !== undefined &&
				quiz !== undefined &&
				lostByAsking(
					listed,
					quiz,
					rules,
					attempt.sure ? attempt.now() : Date.now(),
					attempt.sure
				)));

	/*
	 * The lists come first: only they can be asked for with no harm once time is up. An attempt they
	 * know can be opened at once; if they fail, or take long, it is opened as it is.
	 */
	const since = Date.now();
	const answered = $derived(
		(listed !== undefined && quiz !== undefined) ||
			(quizzes.status !== 'pending' &&
				(attempts.error !== undefined || (attempts.updatedAt ?? 0) >= since))
	);
	let ready = $state(false);
	$effect(() => {
		if (ready) return;
		if (answered) ready = true;
		const timer = setTimeout(() => (ready = true), LISTS_MS);
		return () => clearTimeout(timer);
	});
	/** Its questions may be asked for. */
	let admitted = $state(false);

	/** Has Moodle say whether time is up, where asking for the questions could lose the attempt. */
	async function admit(): Promise<void> {
		if (listed !== undefined && quiz !== undefined && mayBeOver(listed, quiz, attempt.now())) {
			const result = await attempt.arrive();
			if (gone) return;
			if (ending.settle(result) !== 'running' && (result.ok || !refusedStep(result.error))) return;
		}
		admitted = true;
	}
	let admission: Promise<void> | undefined;

	/** Not about the attempt's time, such as a quiz with a password: its questions say what it is. */
	function refusedStep(error: DataError): boolean {
		const code = errorCode(error);
		return code !== undefined && code !== 'notfinished' && code !== 'attemptalreadyclosed';
	}

	/* Once asked for, the rules stay: from then on `lost` holds only their reloads back. */
	let asksRules = $state(false);
	$effect(() => {
		if (asksRules || !ready) return;
		void clock.now;
		if (opened || ((admitted || overdue) && !lost(undefined))) asksRules = true;
	});

	/* The page being left asks no more: a submission changes what Moodle answers. */
	const access = query(
		() =>
			session.current &&
			!ending.finished &&
			asksRules &&
			held(attemptAccessQuery(session.current, quizId, attemptId), lost)
	);

	const loadCode = $derived(errorCode(attempt.loadError));
	const saveCode = $derived(errorCode(attempt.saveError));
	const outOfSequence = $derived(isOutOfSequence(attempt.saveError));
	/* The rows above the questions: a save fails by itself, seconds after the answer. */
	const pageFailure = steady(() => attempt.loadError);
	const refusedSave = steady(() => outOfSequence);
	const closed = $derived(
		loadCode === 'attemptalreadyclosed' || saveCode === 'attemptalreadyclosed'
	);
	/* Moodle answers an attempt that isn't the student's, or no longer exists, with a missing record. */
	const missing = $derived(
		attempt.questions.length === 0 &&
			(attempt.loadError?.kind === 'not_found' ||
				loadCode === 'invalidrecord' ||
				loadCode === 'notyourattempt')
	);
	const overdue = $derived(
		!closed &&
			(ending.overdue ||
				listed?.state === 'overdue' ||
				loadCode === 'stateoverdue' ||
				saveCode === 'stateoverdue')
	);
	/* Not named once it is past: for a minute Moodle still takes the submission. */
	const submitUntil = $derived.by(() => {
		const until = submitBy(listed ?? record, access.data, quiz);
		return until !== null && until > clock.now ? until : null;
	});
	/* Moodle asks a check the app can't give, such as a password: only its site goes on. */
	const onSite = $derived(
		!closed && !overdue && !ending.finished && asksCheck(record, access.data)
	);
	/* Nothing left to answer here: the page says why and leads on. */
	const over = $derived(closed || missing || overdue || onSite);

	const guard = new LeaveGuard({
		active: () => !ending.finished && !over,
		dirty: () => attempt.dirty,
		flush: (turning) => (turning ? attempt.flushTurning() : attempt.flush()),
		inside: (url) => url.pathname === page.url.pathname
	});

	/* The timer: Moodle's end time, a warning at five minutes and one, a submit when time's up. */
	const deadline = $derived(record ? attemptDeadline(record, access.data) : null);
	const clock: AttemptClock = new AttemptClock({
		deadline: () => deadline,
		time: () => attempt.now(),
		timeLimit: () => quiz?.timeLimit ?? null,
		running: () => quiz !== undefined && !ending.finished && !over,
		onphase
	});

	/*
	 * The countdown goes by Moodle's clock: asked for as the page opens, and on coming back to it until
	 * it is known.
	 */
	function askClock() {
		if (deadline === null || attempt.data === undefined || attempt.ahead !== undefined) return;
		if (!over && !ending.finished) untrack(() => void ending.check());
	}
	$effect(askClock);

	/* Moodle can hold it overdue before the clock here says that time is up. */
	$effect(() => {
		if (opened && overdue && !ending.overdue) untrack(() => void ending.expire());
	});

	/** Back on the page, or online: hands in what time-up couldn't, before the grace period is over. */
	function handInAgain(): boolean {
		const waits = ending.timeUp || (opened && overdue);
		if (waits) {
			// Nothing else is asked while it is on its way; without it, how long Moodle still waits.
			void ending.expire().then(() => {
				if (!ending.finished) void access.refresh().catch(() => undefined);
			});
		}
		return waits;
	}

	function onphase(phase: TimerPhase) {
		// While Moodle is asked whether time is up, the time left is a guess.
		if (ending.timeUp && phase !== 'expired') return;
		if (phase === 'warning') {
			toast.show({ message: m.quiz_time_warning(), tone: 'warning', duration: WARNING_MS });
		} else if (phase === 'danger') {
			toast.show({ message: m.quiz_time_last_minute(), tone: 'warning', duration: WARNING_MS });
		} else if (phase === 'expired') {
			/*
			 * Until its questions come, nothing says whether it was opened in time: asked again on the
			 * next tick. `admit` sees to one opened later.
			 */
			if (!opened) clock.again();
			else void ending.expire();
		}
	}

	const countdown = $derived(
		clock.visible && clock.left !== null && clock.phase !== null
			? { left: clock.left, phase: clock.phase }
			: null
	);

	/*
	 * No page in the address: resume where Moodle says the student stopped. An attempt already
	 * over leads to its review instead, which this would supersede.
	 */
	$effect(() => {
		if (requested !== undefined || (listed !== undefined && !isOpenAttempt(listed))) return;
		const waits = attempts.status !== 'error' && attempts.data === undefined;
		if (listed === undefined && waits && !ready) return;
		const resume = listed?.currentPage ?? 0;
		untrack(() => void replaceAttemptPage(ids, resume, depth));
	});

	/* An attempt already over has nothing to answer: its review is what the student wants. */
	$effect(() => {
		if (listed?.state === 'finished' || listed?.state === 'abandoned') {
			untrack(() => ending.finish('review'));
		}
	});

	let pendingSlot: number | undefined;
	let navigated = false;
	let heading = $state<HTMLElement>();
	let courseCut = $state(false);
	let nameCut = $state(false);

	$effect(() => {
		const target = requested;
		// Listed as overdue before the teacher reopened it, it still has to come once the list says so.
		if (target === undefined || !ready || overdue) return;
		untrack(() => void open(target));
	});

	async function open(target: number) {
		const over = () => gone || ending.finished || overdue || onSite || attempt.onlySubmits;
		if (over()) return;
		if (!admitted) {
			await (admission ??= admit().finally(() => (admission = undefined)));
			if (!admitted || over() || target !== requested) return;
		}
		await attempt.load(target);
		if (gone) return;
		if (attempt.loadError) {
			// Asked for again later, its time may be up.
			if (!opened) admitted = false;
			return handleLoadError();
		}
		if (over()) return;
		void attempt.summarize().catch(() => undefined);
		await tick();
		const slot = pendingSlot;
		pendingSlot = undefined;
		if (slot !== undefined) focusQuestion(slot);
		else if (navigated) heading?.focus({ preventScroll: true });
		navigated = false;
	}

	/** Moodle refuses pages a sequential quiz has left behind, or that don't exist. */
	async function handleLoadError() {
		const code = errorCode(attempt.loadError);
		if (code === 'invalidpagenumber' || (code && /out of sequence/i.test(code))) {
			await attempts.refresh();
			const resume = listed?.currentPage ?? 0;
			if (resume !== requested) {
				void replaceAttemptPage(ids, resume, depth);
			}
		}
	}

	function goToPage(target: number, slot?: number) {
		pendingSlot = slot;
		navigated = true;
		void attempt.flushTurning();
		void pushAttemptPage(ids, target, depth);
	}

	function focusQuestion(slot: number) {
		const element = document.getElementById(`question-${slot}`);
		element?.scrollIntoView({ block: 'start', behavior: 'instant' });
		element?.focus({ preventScroll: true });
	}

	/* A question of this page is brought into view once the overlay that led there has closed. */
	async function visit(item: NavItem) {
		navigatorOpen = false;
		if (item.page === current) {
			await tick();
			focusQuestion(item.slot);
		} else if (!sequential) {
			goToPage(item.page, item.slot);
		}
	}

	/* Leaving would lose answers: they couldn't be saved, or time ran out before they were sent. */
	const unsaved = $derived(
		attempt.saveState === 'offline' ||
			attempt.saveState === 'error' ||
			(attempt.dirty && (ending.timeUp || guard.refused))
	);
	/* The time left reads as it runs down, however long the confirmation stays open. */
	const leaveMessage = $derived.by(() => {
		if (unsaved) return m.quiz_leave_unsaved();
		if (clock.left !== null && (quiz?.timeLimit ?? 0) > 0) {
			const left = formatClockLong(Math.ceil(clock.left / 1000));
			return submitsByItself(quiz)
				? m.quiz_leave_timed({ left })
				: m.quiz_leave_timed_unsubmitted({ left });
		}
		return m.quiz_leave_body();
	});

	/* A save Moodle refused as out of sequence takes its current checks, then saves again. */
	let retrying = $state(false);
	async function retrySave() {
		retrying = true;
		try {
			if (outOfSequence) await attempt.resync();
			else await attempt.flush();
		} catch {
			// The failure shows where the save status does.
		} finally {
			retrying = false;
		}
	}

	const gate = new LoadingGate(() => (attempt.loading || !ready) && attempt.questions.length === 0);
	const pageLabel = $derived(
		total === null
			? m.quiz_page({ page: current + 1 })
			: m.quiz_page_of({ page: current + 1, total })
	);
	const position = $derived(total === null ? `${current + 1}` : `${current + 1} / ${total}`);
	const moodleUrl = $derived(
		quiz ? moodleAttemptUrl(attemptId, quiz.courseModule, current) : undefined
	);
	const navItems = $derived(attempt.navItems);
	const canFinish = $derived(!busy && !over);
	const showQuestions = $derived(!over && attempt.questions.length > 0);

	/*
	 * While questions are answered here the attempt says itself that it is offline, with nothing to save
	 * too, and the shell's note, which would lie over the bar, stays away until the attempt is left.
	 */
	const chrome = hasPageChrome() ? getPageChrome() : undefined;
	$effect(() => {
		if (showQuestions) return chrome?.holdOfflineNotice();
	});
	const saveState = $derived(
		showQuestions ? shownSaveState(attempt.saveState, network.online) : attempt.saveState
	);
	/*
	 * The notice goes as the connection is back, for whoever sees it: a screen reader is told. Not where
	 * the page never said it was gone, as when it goes and comes back within one press.
	 */
	let restored = $state(false);
	let saidOffline = false;
	$effect(() => {
		if (!network.online) {
			restored = false;
			saidOffline = true;
		} else if (saidOffline) {
			saidOffline = false;
			// Elsewhere the shell says it, and it would be said again as the questions come.
			restored = untrack(() => showQuestions);
		}
	});
	$effect(() =>
		whenBack(() => {
			if (handInAgain()) return;
			if (attempt.dirty) void attempt.flush().catch(() => undefined);
			else askClock();
		})
	);
</script>

<svelte:head>
	<title>{name ?? m.quiz_title()} · {course.title ?? m.course_loading()} · {m.app_name()}</title>
</svelte:head>

<svelte:document
	onvisibilitychange={() => {
		if (document.visibilityState !== 'hidden') {
			if (!handInAgain()) askClock();
		} else if (attempt.dirty) void attempt.flush().catch(() => undefined);
	}}
/>

<Immersive />

<div class="attempt" data-course={course.slot}>
	<AttemptBar
		course={course.title}
		name={name ?? m.quiz_title()}
		bind:courseCut
		bind:nameCut
		{saveState}
		onretry={() => void retrySave()}
		{countdown}
		finish={showQuestions && !last}
		finishDisabled={!canFinish}
		onfinish={() => submitCheck.show()}
		onexit={() => goto(quizPath(course.id, quizId))}
	/>

	<p class="sr-only" role="status">{restored && showQuestions ? m.shell_online() : ''}</p>

	<div class="frame">
		<section class="main" aria-labelledby="attempt-heading">
			<!-- What the bar above has cut, in full; a screen reader has read all of it there. -->
			{#if courseCut || nameCut}
				<div class="whole" aria-hidden="true">
					{#if courseCut}<p class="whole-course">{course.title}</p>{/if}
					{#if nameCut}<p class="whole-name">{name ?? m.quiz_title()}</p>{/if}
				</div>
			{/if}
			<div class={['page-head', { over }]}>
				<h1 class="page-label" id="attempt-heading" tabindex="-1" bind:this={heading}>
					<span class="attempt-number">
						{record?.attempt
							? m.quiz_attempt_number({ number: record.attempt })
							: m.quiz_attempt_unknown()}
					</span>
					<!-- The dock says it below, where it stands. -->
					<span class={['page-of', { docked: showQuestions }]}>{pageLabel}</span>
				</h1>
				{#if total !== null && total > 1}
					<ProgressBar value={current + 1} max={total} label={pageLabel} hideLabel size="sm" />
				{/if}
			</div>

			{#if closed}
				<EmptyState size="page" title={m.quiz_attempt_closed()}>
					{#snippet action()}
						<Button variant="solid" onclick={() => ending.finish('review')}>
							{m.quiz_see_review()}
						</Button>
					{/snippet}
				</EmptyState>
			{:else if missing}
				<EmptyState size="page" title={m.quiz_attempt_missing()}>
					{#snippet action()}
						<Button variant="tonal" onclick={() => ending.finish('quiz')}>
							{m.quiz_back_to_quiz()}
						</Button>
					{/snippet}
				</EmptyState>
			{:else if onSite}
				<EmptyState
					size="page"
					icon={IconLockKey}
					title={m.quiz_on_site_title()}
					body={m.quiz_error_access()}
				>
					{#snippet action()}
						<Button
							variant="solid"
							trailingIcon={IconArrowSquareOut}
							href={moodleAttemptUrl(attemptId, quiz?.courseModule ?? 0, current)}
							disabled={quiz === undefined}
						>
							{m.quiz_open_moodle()}
						</Button>
					{/snippet}
				</EmptyState>
			{:else if overdue}
				<OverdueNotice
					deadline={submitUntil}
					number={record?.attempt ?? null}
					onsubmit={() => ending.submitOverdue()}
				/>
			{:else if attempt.loadError && attempt.questions.length === 0}
				<div class="failed">
					<ErrorState
						title={m.quiz_load_attempt_failed()}
						asked
						message={quizErrorMessage(attempt.loadError)}
						onretry={() => void open(current)}
						retrying={attempt.loading}
					/>
					<Button variant="ghost" onclick={() => ending.finish('quiz')}>
						{m.quiz_back_to_quiz()}
					</Button>
				</div>
			{:else if attempt.questions.length === 0}
				<div class="questions" role="status" aria-busy="true" aria-label={m.quiz_loading_attempt()}>
					{#if gate.visible}
						{#each { length: 2 }, index (index)}
							<div class="question-skeleton">
								<Skeleton width="22%" height="0.8em" />
								<Skeleton width="85%" height="1.1em" />
								<Skeleton width="60%" height="1.1em" />
								<Skeleton width="100%" height="52px" radius="var(--r-md)" />
								<Skeleton width="100%" height="52px" radius="var(--r-md)" />
							</div>
						{/each}
					{/if}
				</div>
			{:else}
				{#if pageFailure.current}
					<ErrorState
						variant="stale"
						asked
						message={quizErrorMessage(pageFailure.current)}
						onretry={() => void attempt.load(current)}
						retrying={attempt.loading}
					/>
				{/if}
				{#if refusedSave.current}
					<ErrorState
						variant="stale"
						message={m.quiz_error_out_of_sequence()}
						onretry={() => void retrySave()}
						{retrying}
					/>
				{/if}
				<div class={['questions', { dimmed: busy }]} aria-busy={busy}>
					{#each attempt.questions as question (questionKey(question))}
						<QuestionCard
							{question}
							mode="attempt"
							response={attempt.responses.get(question.slot) ?? {}}
							flagged={attempt.flags.get(question.slot) ?? question.flagged}
							disabled={busy || ending.timeUp}
							unsaved={saveState === 'error' || saveState === 'offline' ? saveState : undefined}
							{moodleUrl}
							onanswer={(field, value) => attempt.answer(question.slot, field, value)}
							onflag={() => attempt.toggleFlag(question.slot)}
						/>
					{/each}
				</div>
				<nav class="pager" aria-label={m.quiz_pages_label()}>
					<Pager
						size="lg"
						back={!sequential && current > 0}
						{last}
						ready={attempt.data !== undefined}
						{busy}
						onprevious={() => goToPage(current - 1)}
						onnext={() => goToPage(attempt.data?.nextPage ?? current + 1)}
						onfinish={() => submitCheck.show()}
					/>
				</nav>
			{/if}
		</section>

		<aside class={['side', { over }]} aria-label={m.quiz_navigator()}>
			<NavigatorCard
				items={navItems}
				page={current}
				{sequential}
				onselect={visit}
				finishDisabled={!canFinish}
				onfinish={() => submitCheck.show()}
			/>
		</aside>
	</div>

	{#if showQuestions}
		<AttemptDock
			{position}
			{last}
			onnavigator={() => (navigatorOpen = true)}
			{saveState}
			{retrying}
			onretry={() => void retrySave()}
		>
			<Pager
				size="md"
				back={!sequential && current > 0}
				{last}
				ready={attempt.data !== undefined}
				{busy}
				onprevious={() => goToPage(current - 1)}
				onnext={() => goToPage(attempt.data?.nextPage ?? current + 1)}
				onfinish={() => submitCheck.show()}
			/>
		</AttemptDock>
	{/if}
</div>

<Overlay bind:open={navigatorOpen} title={m.quiz_navigator()} subtitle={pageLabel} size="sm">
	<div class="sheet" data-course={course.slot}>
		<Navigator items={navItems} page={current} {sequential} onselect={visit} />
	</div>
	{#snippet footer()}
		<Button
			variant="solid"
			full
			icon={IconPaperPlane}
			disabled={!canFinish}
			onclick={() => {
				navigatorOpen = false;
				submitCheck.show();
			}}
		>
			{m.quiz_finish()}
		</Button>
	{/snippet}
</Overlay>

<SubmitDialog check={submitCheck} onvisit={visit} saveState={attempt.saveState} />

<ConfirmDialog
	bind:open={guard.open}
	title={m.quiz_leave_title()}
	message={leaveMessage}
	confirmLabel={m.quiz_leave()}
	cancelLabel={m.quiz_stay()}
	onconfirm={() => guard.leave(unsaved)}
	errorMessage={() =>
		attempt.saveError ? quizErrorMessage(attempt.saveError) : m.quiz_save_failed()}
/>

<TimeUpDialog
	open={ending.timeUp}
	error={ending.timeUpError}
	onretry={() => void ending.expire()}
	onback={() => {
		const back = () => ending.finish('quiz');
		if (attempt.dirty) guard.ask(back);
		else back();
	}}
/>

<style>
	.attempt {
		--bar-h: 60px;
		/* The page's own bar takes the shell's place, and is in the scroll padding already. */
		--shell-inset-top: 0px;
		display: grid;
		grid-template-rows: auto 1fr auto;
		min-block-size: 100dvh;
		background: var(--bg);
	}

	.frame {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--sp-7);
		inline-size: 100%;
		max-inline-size: calc(var(--w-dashboard) + 2 * var(--gutter));
		margin-inline: auto;
		padding: var(--sp-5) var(--gutter) var(--sp-8);
	}

	.main {
		display: grid;
		align-content: start;
		gap: var(--sp-5);
		min-inline-size: 0;
		container-type: inline-size;
	}

	.whole {
		display: grid;
		gap: 2px;
		overflow-wrap: anywhere;
	}

	.whole-course {
		color: var(--course-ink);
		font: var(--type-overline);
		letter-spacing: var(--track-overline);
		text-transform: uppercase;
	}

	.whole-name {
		font: var(--type-title-s);
	}

	/* State takes the course's colour, as the navigator's answered tiles do; the app's is for actions. */
	.page-head {
		--accent: var(--course-bar);
		display: grid;
		gap: 10px;
	}

	.page-label {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 4px 12px;
		color: var(--text-muted);
		font: var(--type-ui);
		outline: none;
	}

	.attempt-number {
		color: var(--text);
		font: var(--type-title-m);
		letter-spacing: var(--track-title-m);
	}

	@media (width < 1024px) {
		.page-of.docked {
			position: absolute;
			overflow: hidden;
			inline-size: 1px;
			block-size: 1px;
			clip-path: inset(50%);
			white-space: nowrap;
		}
	}

	.questions {
		display: grid;
		gap: var(--sp-4);
		transition: opacity var(--dur-base) var(--ease-out);
	}

	.dimmed {
		opacity: 0.55;
	}

	.question-skeleton {
		display: grid;
		gap: 12px;
		padding: 24px;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1);
	}

	.pager {
		display: none;
		align-items: center;
		gap: 12px;
		padding-block-start: var(--sp-2);
	}

	.side {
		display: none;
	}

	.sheet {
		padding-block: 4px 8px;
	}

	.page-head.over,
	.side.over {
		display: none;
	}

	.failed {
		display: grid;
		justify-items: center;
		gap: var(--sp-2);
	}

	@media (width >= 1024px) {
		.frame {
			grid-template-columns: minmax(0, 1fr) 300px;
			padding-block-start: var(--sp-7);
		}

		.side {
			display: block;
		}

		.pager {
			display: flex;
		}
	}
</style>
