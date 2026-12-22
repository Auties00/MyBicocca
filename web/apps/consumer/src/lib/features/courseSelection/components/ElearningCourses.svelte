<script lang="ts">
	import { tick } from 'svelte';
	import IconArrowSquareOut from '~icons/ph/arrow-square-out';
	import IconGraduationCap from '~icons/ph/graduation-cap-duotone';
	import IconLock from '~icons/ph/lock-simple-fill';
	import { moodleCourseUrl } from '#lib/features/elearning/links.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Badge from '#lib/ui/Badge.svelte';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import StatusChip from '#lib/ui/StatusChip.svelte';
	import type { ElearningCoursesController } from '../controller.svelte.ts';
	import { courseName, spaceLabels } from '../labels.ts';
	import { holdsMaterial } from '../spaces.ts';

	interface Props {
		controller: ElearningCoursesController;
		/** Looks the courses up again after a failure. */
		onretry: () => void;
		/** The level of the course headings, under the page's own title. */
		level?: 2 | 3;
		/**
		 * Only the courses of this year of the degree, as one page of a step that goes through the
		 * years one at a time ({@link ElearningCoursesController.loadYears}).
		 */
		year?: number;
	}

	let { controller, onretry, level = 2, year }: Props = $props();

	const groups = $derived(controller.groupsIn(year));
	const pending = $derived(controller.pendingIn(year));
	const refused = $derived(controller.refusedIn(year));
	const complete = $derived(controller.completeIn(year));
	/* A year's page is up once Moodle has answered for it; without a year, once the whole list is in. */
	const shown = $derived(year === undefined ? groups !== undefined : controller.yearReady(year));
	const failed = $derived(year === undefined ? controller.error : controller.yearError(year));
	const retry = () => (year === undefined ? onretry() : void controller.retryYear(year));

	let summary = $state<HTMLElement>();

	/*
	 * The button pressed is gone once its space is settled: the focus goes to the summary, which
	 * says what changed, instead of being lost.
	 */
	async function settle(action: Promise<unknown>) {
		await action;
		await tick();
		if (document.activeElement === document.body) summary?.focus();
	}
</script>

{#if shown && groups}
	{#if groups.length === 0}
		<EmptyState
			title={m.courses_elearning_none()}
			body={m.courses_elearning_none_selected()}
			icon={IconGraduationCap}
			tone="neutral"
		/>
	{:else}
		{@const missing = pending.length}
		{@const progress = controller.progress}
		<div class="courses">
			<!-- Always there, so what a subscription changes is announced. -->
			<div class="summary" role="status" tabindex="-1" bind:this={summary}>
				{#if progress || missing > 0}
					<Banner
						tone="accent"
						icon={IconGraduationCap}
						title={progress
							? m.courses_elearning_progress({
									done: Math.min(progress.done + 1, progress.total),
									total: progress.total
								})
							: m.courses_elearning_missing_title({ count: missing })}
						message={m.courses_elearning_missing_body()}
					>
						{#snippet actions()}
							<Button
								variant="solid"
								size="sm"
								loading={progress !== undefined}
								disabled={!progress && controller.busy}
								onclick={() => void settle(controller.subscribeAll(year))}
							>
								{m.courses_elearning_subscribe_all({ count: progress?.total ?? missing })}
							</Button>
						{/snippet}
					</Banner>
				{:else if complete}
					<Banner tone="success" title={m.courses_elearning_complete()} />
				{:else if refused.length === 0}
					<Banner tone="neutral" message={m.courses_elearning_nothing()} />
				{/if}
				{#if refused.length > 0}
					<Banner
						tone="warning"
						title={m.courses_elearning_refused_title({ count: refused.length })}
						message={m.courses_elearning_refused_body()}
					/>
				{/if}
			</div>
			{#each groups as group (group.course.code)}
				{@const course = courseName(group.course.name)}
				{#snippet todo()}
					{#if group.missing > 0}
						<Badge tone="accent">
							{m.courses_elearning_course_missing({ count: group.missing })}
						</Badge>
					{/if}
				{/snippet}
				<ListGroup
					title={course}
					description={group.shared ? m.courses_elearning_shared() : undefined}
					size="sm"
					{level}
					actions={todo}
				>
					{#each group.spaces as space (space.course.id)}
						{@const status = controller.statusOf(space)}
						{@const labels = spaceLabels(course, space)}
						{@const name = courseName(space.course.name)}
						{#snippet mark()}
							{#if holdsMaterial(space)}
								<Badge tone="accent">{m.courses_elearning_material_here()}</Badge>
							{:else if space.own && space.role === 'variant'}
								<Badge tone="accent">{m.courses_elearning_role_yours()}</Badge>
							{/if}
						{/snippet}
						{#snippet detail()}
							{#if status === 'browser'}
								<span class="failed">{m.courses_elearning_needs_browser()}</span>
							{:else}
								<span translate="no">{labels.detail}</span>
							{/if}
						{/snippet}
						{#snippet chip()}
							{#if status === 'enrolled'}
								<StatusChip status="success" label={m.courses_elearning_enrolled()} size="sm" />
							{:else}
								<StatusChip
									status="neutral"
									icon={IconLock}
									label={m.courses_elearning_closed()}
									size="sm"
								/>
							{/if}
						{/snippet}
						{#snippet action()}
							{#if status === 'browser'}
								<Button
									variant="tonal"
									size="sm"
									trailingIcon={IconArrowSquareOut}
									href={moodleCourseUrl(space.course.id)}
									label={m.courses_elearning_open_moodle_for({ course: name })}
								>
									{m.courses_elearning_open_moodle()}
								</Button>
							{:else}
								<!-- The spaces to follow ask for it; the other splits only offer it. -->
								<Button
									variant={space.own ? 'tonal' : 'outline'}
									size="sm"
									loading={status === 'subscribing'}
									label={m.courses_elearning_subscribe_to({ course: name })}
									onclick={() => void settle(controller.subscribe(space))}
								>
									{m.courses_elearning_subscribe()}
								</Button>
							{/if}
						{/snippet}
						<ListRow
							title={labels.title}
							titleLang="it"
							badge={mark}
							description={detail}
							lines={status === 'browser' ? 3 : 2}
							muted={!space.own && status !== 'enrolled'}
							trailing={status === 'enrolled' || status === 'closed' ? chip : undefined}
							actions={status === 'enrolled' || status === 'closed' ? undefined : action}
						/>
					{:else}
						<ListRow title={m.courses_elearning_no_space()} muted />
					{/each}
				</ListGroup>
			{/each}
		</div>
	{/if}
{:else if failed}
	<ErrorState
		message={m.courses_elearning_error()}
		onretry={retry}
		retrying={year === undefined ? controller.loading : controller.loadingYears.has(year)}
	/>
{:else}
	<div class="courses" role="status" aria-busy="true">
		<span class="sr-only">{m.courses_elearning_loading()}</span>
		{#each [2, 1, 2] as rows, group (group)}
			<div class="placeholder" aria-hidden="true">
				<div class="placeholder-head"><Skeleton variant="text" width="46%" /></div>
				{#each { length: rows }, row (row)}
					<div class="placeholder-row">
						<div class="placeholder-text">
							<Skeleton variant="text" width={row === 0 ? '40%' : '28%'} />
							<Skeleton variant="text" width="34%" />
						</div>
						<Skeleton width="76px" height="26px" radius="var(--r-pill)" />
					</div>
				{/each}
			</div>
		{/each}
	</div>
{/if}

<style>
	.courses {
		display: grid;
		gap: 16px;
		inline-size: 100%;
	}

	.summary {
		display: grid;
		gap: 8px;
	}

	.summary:focus-visible {
		border-radius: var(--r-md);
	}

	.failed {
		color: var(--danger);
	}

	.placeholder {
		display: grid;
		gap: 2px;
		overflow: hidden;
		border-radius: var(--r-lg);
	}

	.placeholder-head,
	.placeholder-row {
		background: var(--row-fill, var(--surface));
		box-shadow: var(--inner-light);
	}

	.placeholder-head {
		padding: 16px;
	}

	.placeholder-row {
		display: flex;
		align-items: center;
		gap: 12px;
		min-block-size: 60px;
		/* Where a row's text starts: after the empty leading column. */
		padding: 10px 16px 10px 28px;
	}

	.placeholder-text {
		flex: 1;
		display: grid;
		gap: 6px;
	}
</style>
