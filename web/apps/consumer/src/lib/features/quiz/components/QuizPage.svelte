<script lang="ts">
	import { untrack } from 'svelte';
	import IconArrowClockwise from '~icons/ph/arrow-clockwise';
	import IconCalendarX from '~icons/ph/calendar-x';
	import IconClock from '~icons/ph/clock';
	import IconExamDuotone from '~icons/ph/exam-duotone';
	import IconFlagCheckered from '~icons/ph/flag-checkered';
	import IconRepeat from '~icons/ph/repeat';
	import IconTimer from '~icons/ph/timer';
	import { now as minute } from '#lib/data/clock.svelte.ts';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import { network } from '#lib/data/network.svelte.ts';
	import { query } from '#lib/data/query.svelte.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import TeacherHtml from '#lib/features/course/components/TeacherHtml.svelte';
	import { displayName } from '#lib/features/course/content.ts';
	import { getCourse } from '#lib/features/course/course.svelte.ts';
	import { isRenderableHtml } from '#lib/format/html.ts';
	import Pieces from '#lib/ui/Pieces.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import Card from '#lib/ui/Card.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import Facts, { type Fact } from '#lib/ui/Facts.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { LoadingGate } from '#lib/ui/loadingGate.svelte.ts';
	import { expanded } from '#lib/ui/media.ts';
	import Meter from '#lib/ui/Meter.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import PullToRefresh from '#lib/ui/PullToRefresh.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import Stat from '#lib/ui/Stat.svelte';
	import { formatInstant, formatScore, gradingMethodLabel } from '../format.ts';
	import { quizzesPath } from '../links.ts';
	import {
		isOpenAttempt,
		lostByAsking,
		maxAttempts,
		overallFeedbackShown,
		ownAttempts,
		ranOut,
		scheduleOf,
		type AttemptAccess
	} from '../model.ts';
	import {
		accessQuery,
		attemptAccessQuery,
		attemptsQuery,
		bestGradeQuery,
		courseQuizzesQuery,
		heldWhile
	} from '../queries.ts';
	import { CombinedFeedback } from '../review.svelte.ts';
	import AttemptList from './AttemptList.svelte';
	import GradeFeedback from './GradeFeedback.svelte';
	import QuizAction from './QuizAction.svelte';

	interface Props {
		quizId: number;
	}

	let { quizId }: Props = $props();

	/** How long the open attempt's rules wait for the lists. */
	const LISTS_MS = 3000;

	const course = getCourse();
	const quizzes = query(() => session.current && courseQuizzesQuery(session.current, course.id));
	const attempts = query(() => session.current && attemptsQuery(session.current, quizId));
	const best = query(() => session.current && bestGradeQuery(session.current, quizId));
	const access = query(() => session.current && accessQuery(session.current, quizId));

	const now = $derived(minute.current);

	const quiz = $derived(quizzes.data?.quizzes.find((candidate) => candidate.id === quizId));
	const name = $derived(quiz ? displayName(quiz.name, course.language) || quiz.name : undefined);
	const own = $derived(ownAttempts(attempts.data?.attempts ?? []));

	/** Whether asking for the open attempt's rules could have Moodle abandon it. */
	function lost(rules: Pick<AttemptAccess, 'endtime'> | undefined): boolean {
		const open = own.find(isOpenAttempt);
		return (
			open !== undefined && quiz !== undefined && lostByAsking(open, quiz, rules, Date.now(), false)
		);
	}
	/*
	 * The lists come first: they say whether an attempt's time is up, and asking for them can't close
	 * it. If they fail, or take long, its rules are asked for all the same.
	 */
	const since = $derived.by(() => {
		void quizId;
		return Date.now();
	});
	const listsAnswered = $derived(
		quizzes.status !== 'pending' &&
			(attempts.error !== undefined || (attempts.updatedAt ?? 0) >= since)
	);
	/** The quiz whose rules are asked for; from then on only their reloads are held back. */
	let asksFor = $state<number>();
	let waitedFor = $state<number>();
	$effect(() => {
		const id = quizId;
		if (asksFor === id) return;
		void minute.current;
		if ((listsAnswered || waitedFor === id) && !lost(undefined)) asksFor = id;
	});
	$effect(() => {
		const id = quizId;
		const timer = setTimeout(() => (waitedFor = id), LISTS_MS);
		return () => clearTimeout(timer);
	});
	const attemptAccess = query(
		() =>
			session.current &&
			asksFor === quizId &&
			heldWhile(attemptAccessQuery(session.current, quizId), lost)
	);

	const bestGrade = $derived(
		best.data?.hasGrade && best.data.grade !== null ? best.data.grade : undefined
	);
	const pass = $derived(best.data?.gradeToPass ? best.data.gradeToPass : undefined);
	/* Moodle words the grade so far as the teacher's band for it, when the review settings allow. */
	const combined = new CombinedFeedback(() => quiz);
	const feedbackShown = $derived(
		quiz !== undefined &&
			combined.ready &&
			overallFeedbackShown(quiz, own, now.getTime(), combined.value)
	);

	/*
	 * Moodle closes an attempt whose time ran out when asked for its access: the attempts and the
	 * grade loaded alongside are then out of date. Once per answer, so a refresh can't loop.
	 */
	let checkedAt = 0;
	$effect(() => {
		const answeredAt = attemptAccess.refreshing ? 0 : (attemptAccess.updatedAt ?? 0);
		const open = own.find(isOpenAttempt);
		if (answeredAt <= checkedAt || open === undefined) return;
		if (!ranOut(open, attemptAccess.data, answeredAt)) return;
		checkedAt = answeredAt;
		untrack(() => {
			void attempts.refresh();
			void best.refresh();
			void access.refresh();
		});
	});

	const facts = $derived.by((): Fact[] => {
		if (!quiz) return [];
		const max = maxAttempts(quiz);
		const used = own.length;
		const list: Fact[] = [];
		/* Attempts that didn't load are not none taken: only that there is no limit stays true. */
		if (attempts.data || max === null) {
			list.push({
				label: m.quiz_attempts_label(),
				icon: IconRepeat,
				value:
					max !== null
						? m.quiz_attempts_used({ used, max })
						: used === 0
							? m.quiz_attempts_unlimited()
							: m.quiz_attempts_used_unlimited({ count: used })
			});
		}
		list.push({
			label: m.quiz_time_label(),
			icon: IconTimer,
			value:
				(quiz.timeLimit ?? 0) > 0
					? m.quiz_minutes_long({ count: Math.floor((quiz.timeLimit ?? 0) / 60) })
					: m.quiz_no_time_limit()
		});
		const schedule = scheduleOf(quiz, now);
		if (schedule?.kind === 'opens') {
			list.push({
				label: m.quiz_opening_label(),
				icon: IconClock,
				value: formatInstant(schedule.at)
			});
		} else if (schedule) {
			const closed = schedule.kind === 'closed';
			list.push({
				label: m.quiz_closing_label(),
				icon: closed ? IconCalendarX : IconClock,
				value: closed
					? m.quiz_closed_on_long({ date: formatInstant(schedule.at) })
					: formatInstant(schedule.at)
			});
		}
		if (pass !== undefined) {
			list.push({
				label: m.quiz_pass_label(),
				icon: IconFlagCheckered,
				value:
					quiz.grade === null
						? formatScore(pass, quiz)
						: m.quiz_score_of({
								score: formatScore(pass, quiz),
								max: formatScore(quiz.grade, quiz)
							})
			});
		}
		return list;
	});

	const intro = $derived(quiz && isRenderableHtml(quiz.intro) ? quiz.intro : null);
	/*
	 * The page waits for the grade, the attempts and whether the grade has feedback, each an answer or
	 * a failure: shown before them it says there is no grade yet, then moves twice as they come.
	 */
	const answered = $derived(
		best.status !== 'pending' &&
			attempts.status !== 'pending' &&
			(bestGrade === undefined || combined.ready)
	);
	/* Once shown it stays, whatever a newer list of quizzes asks again: a start may be under way. */
	let shownFor = $state<number>();
	$effect(() => {
		if (answered) shownFor = quizId;
		else if (quiz === undefined) shownFor = undefined;
	});
	const ready = $derived(answered || shownFor === quizId);
	const gate = new LoadingGate(() => (quiz === undefined ? quizzes.status !== 'error' : !ready));
	const back = $derived({ href: quizzesPath(course.id), label: m.quiz_back_quizzes() });
	const failure = $derived(quizzes.error ?? attempts.error);
	/* The browser may claim a connection that Moodle can't reach: the last failure says so too. */
	const online = $derived(network.online && failure?.kind !== 'offline');
	/* Data kept from before a failed refresh; a grade or attempts that never loaded say so themselves. */
	const stale = $derived([quizzes, attempts, best].filter((answer) => answer.data && answer.error));
	const staleFailure = $derived(stale[0]?.error);
	const updatedAt = $derived.by(() => {
		const oldest = Math.min(...stale.map((answer) => answer.updatedAt ?? Infinity));
		return Number.isFinite(oldest) ? new Date(oldest) : undefined;
	});

	const answers = [quizzes, attempts, best, access, attemptAccess];
	const refreshing = $derived(answers.some((answer) => answer.refreshing));
	const refresh = () => Promise.all(answers.map((answer) => answer.refresh()));
</script>

<svelte:head>
	<title>{name ?? m.quiz_title()} · {course.title ?? m.course_loading()} · {m.app_name()}</title>
</svelte:head>

{#snippet coming()}
	<div class="layout" role="status" aria-busy="true" aria-label={m.quiz_loading()}>
		{#if gate.visible}
			<div class="summary">
				<div class="grade skeleton-grade">
					<Skeleton variant="text" width="90px" />
					<span class="skeleton-numeral"><Skeleton variant="text" width="120px" /></span>
					<Skeleton height="8px" radius="var(--r-pill)" />
				</div>
				<div class="facts">
					<Skeleton width="100%" height="var(--facts-h)" radius="var(--r-lg)" />
				</div>
			</div>
			<div class="side">
				<div class="action">
					<Skeleton width="100%" height="122px" radius="var(--r-lg)" />
				</div>
				<div class="attempts">
					<Skeleton width="100%" height="200px" radius="var(--r-lg)" />
				</div>
			</div>
		{/if}
	</div>
{/snippet}

{#snippet reload()}
	<IconButton
		icon={IconArrowClockwise}
		label={m.common_refresh()}
		variant="outline"
		loading={refreshing}
		onclick={refresh}
	/>
{/snippet}

<!-- Below 1024 px a pull refreshes, in place of the button. -->
<PullToRefresh onrefresh={refresh} {refreshing}>
	<Page width="dashboard">
		<div class="quiz" data-course={course.slot}>
			{#if quiz && name}
				<!-- The course's name can come after the quiz's: its line held while it is asked for, or the
			     title moves; with both answers in and no name, no line. -->
				<PageHeader
					eyebrow={course.title}
					loading={course.title === undefined &&
					(course.enrolled.status === 'pending' || course.record.status === 'pending')
						? { subtitle: false }
						: false}
					title={name}
					{back}
					actions={expanded.current ? reload : undefined}
					iconActions
				/>

				{#if staleFailure}
					<ErrorState
						variant="stale"
						message={errorMessage(staleFailure)}
						{updatedAt}
						onretry={() => {
							void quizzes.refresh();
							void attempts.refresh();
							void best.refresh();
						}}
						retrying={quizzes.refreshing || attempts.refreshing || best.refreshing}
					/>
				{/if}

				{#if ready}
					<div class="layout">
						<section class="summary" aria-label={m.quiz_overview_label()}>
							<div class="grade">
								{#if bestGrade !== undefined}
									<Stat
										label={m.quiz_best_grade()}
										value={formatScore(bestGrade, quiz)}
										unit={quiz.grade !== null ? `/ ${formatScore(quiz.grade, quiz)}` : undefined}
										caption={gradingMethodLabel(quiz.gradeMethod) ?? undefined}
										size="lg"
									/>
									{#if quiz.grade}
										<Meter
											value={bestGrade}
											max={quiz.grade}
											label={m.quiz_best_grade()}
											valueText={m.quiz_score_of({
												score: formatScore(bestGrade, quiz),
												max: formatScore(quiz.grade, quiz)
											})}
											marks={pass !== undefined ? [pass] : []}
											hideLabel
										/>
									{/if}
									{#if feedbackShown}
										<GradeFeedback quizId={quiz.id} grade={bestGrade} />
									{/if}
								{:else}
									<p class="grade-label">{m.quiz_best_grade()}</p>
									{#if best.data}
										<p class="no-grade">{m.quiz_no_grade_yet()}</p>
									{:else}
										<div class="grade-failed">
											{#if best.error}<p>{errorMessage(best.error)}</p>{/if}
											<Button
												variant="tonal"
												size="sm"
												loading={best.refreshing}
												onclick={best.refresh}
											>
												{m.common_retry()}
											</Button>
										</div>
									{/if}
								{/if}
							</div>
							<div class="facts">
								<Facts items={facts}>
									{#snippet value(fact)}<Pieces parts={fact.value} />{/snippet}
								</Facts>
							</div>
						</section>

						<div class="side">
							<div class="action">
								<Card padding="lg">
									{#if attempts.data}
										<QuizAction
											{quiz}
											attempts={attempts.data.attempts}
											access={access.data}
											attemptAccess={attemptAccess.data}
											courseId={course.id}
											{online}
											{now}
										/>
									{:else}
										<!-- Without the attempts, starting could clash with one in progress or one too many. -->
										<div class="action-failed">
											<Button variant="tonal" size="lg" full disabled>{m.quiz_start()}</Button>
											<p class="hint">{m.quiz_attempts_unknown()}</p>
											<Button
												variant="ghost"
												size="sm"
												loading={attempts.refreshing}
												onclick={attempts.refresh}
											>
												{m.common_retry()}
											</Button>
										</div>
									{/if}
								</Card>
							</div>
							{#if own.length > 0}
								<div class="attempts">
									<AttemptList
										{quiz}
										attempts={own}
										courseId={course.id}
										reviewable={access.data?.canReviewMyAttempts !== false}
										{online}
									/>
								</div>
							{/if}
						</div>

						{#if intro}
							<section class="intro">
								<Card title={m.quiz_instructions()} level={2} padding="lg">
									<TeacherHtml html={intro} />
								</Card>
							</section>
						{/if}
					</div>
				{:else}
					{@render coming()}
				{/if}
			{:else if quizzes.status === 'error' && quizzes.error && !quizzes.data}
				<PageHeader title={m.quiz_title()} {back} />
				<ErrorState
					title={m.quiz_load_quiz_failed()}
					size="page"
					message={errorMessage(quizzes.error)}
					onretry={quizzes.refresh}
					retrying={quizzes.refreshing}
				/>
			{:else if quizzes.data && !quizzes.refreshing}
				<PageHeader title={m.quiz_title()} {back} />
				<EmptyState
					size="page"
					icon={IconExamDuotone}
					title={m.quiz_not_found_title()}
					body={m.quiz_not_found_body()}
				>
					{#snippet action()}
						<Button variant="tonal" href={quizzesPath(course.id)}>{m.quiz_all_quizzes()}</Button>
					{/snippet}
				</EmptyState>
			{:else}
				<PageHeader title="" {back} loading={{ title: 1 }} />
				{@render coming()}
			{/if}
		</div>
	</Page>
</PullToRefresh>

<style>
	.quiz {
		display: grid;
		gap: var(--page-gap);
		min-inline-size: 0;
	}

	/*
	 * On phones the action follows the grade, so it shows without scrolling; from 880 px the
	 * summary and the action with the attempts sit side by side.
	 */
	.layout {
		display: grid;
		grid-template-areas: 'grade' 'action' 'facts' 'attempts' 'intro';
		gap: var(--sp-5);
		align-items: start;
	}

	.summary,
	.side {
		display: contents;
	}

	.grade {
		grid-area: grade;
		display: grid;
		gap: 16px;
		padding: 22px 24px 24px;
		border-radius: var(--r-xl);
		background: var(--course-container);
	}

	.facts {
		--facts-h: 244px;
		grid-area: facts;
		min-inline-size: 0;
	}

	@container page (width >= 480px) {
		.facts {
			--facts-h: 122px;
		}
	}

	.action {
		grid-area: action;
		container: action / inline-size;
	}

	.attempts {
		grid-area: attempts;
		min-inline-size: 0;
	}

	@container page (width >= 860px) {
		.layout {
			grid-template-columns: minmax(0, 1fr) minmax(300px, 380px);
			grid-template-areas: 'summary side' 'intro side';
			column-gap: var(--page-gap);
		}

		.summary,
		.side {
			display: grid;
			gap: var(--sp-5);
			min-inline-size: 0;
		}

		.summary {
			grid-area: summary;
		}

		.grade,
		.facts,
		.action,
		.attempts {
			grid-area: auto;
		}

		.side {
			grid-area: side;
			position: sticky;
			inset-block-start: calc(var(--topbar-h) + 24px);
		}
	}

	.grade-label {
		color: var(--text-muted);
		font: var(--type-ui);
	}

	.no-grade {
		margin-block-start: -10px;
		font: var(--type-title-m);
		letter-spacing: var(--track-title-m);
	}

	.grade-failed {
		display: grid;
		justify-items: start;
		gap: 12px;
		margin-block-start: -10px;
	}

	.grade :global(.track) {
		background: color-mix(in oklch, var(--course-bar) 18%, var(--surface));
	}

	.grade :global(.fill) {
		background: var(--course-bar);
	}

	.grade :global(.mark) {
		background: var(--text);
	}

	.intro {
		grid-area: intro;
		min-inline-size: 0;
	}

	.action-failed {
		display: grid;
		justify-items: start;
		gap: 10px;
	}

	.hint {
		color: var(--text-muted);
		font: var(--type-meta);
		letter-spacing: var(--track-meta);
		text-wrap: pretty;
	}

	.skeleton-grade {
		gap: 10px;
	}

	.skeleton-numeral {
		font: var(--type-numeral-l);
	}
</style>
