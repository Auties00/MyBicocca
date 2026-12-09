<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import IconBookOpen from '~icons/ph/book-open-text-duotone';
	import IconPencil from '~icons/ph/pencil-simple-line';
	import { isOpenCareer } from '#lib/data/careers.ts';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import { query } from '#lib/data/query.svelte.ts';
	import CareerTabs from '#lib/features/careers/CareerTabs.svelte';
	import ClosedCareerBanner from '#lib/features/careers/ClosedCareerBanner.svelte';
	import { pageScope } from '#lib/features/careers/scope.svelte.ts';
	import { setCourseFrame } from '#lib/features/profile/courseFrame.ts';
	import { recordBookRowsQuery } from '#lib/features/profile/queries.ts';
	import { toLibrettoRow, type LibrettoRow } from '#lib/features/profile/transcript.ts';
	import { formatDate } from '#lib/format/dates.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { shellHref } from '#lib/shell/nav.ts';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import { LoadingGate } from '#lib/ui/loadingGate.svelte.ts';
	import Fab from '#lib/ui/Fab.svelte';
	import ListDetail from '#lib/ui/ListDetail.svelte';
	import { expanded } from '#lib/ui/media.ts';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import { tooltip } from '#lib/ui/tooltip.svelte.ts';
	import { StudyPlanData } from '../data.svelte.ts';
	import { planSubtitle } from '../labels.ts';
	import { studyPlanExamHref } from '../links.ts';
	import { groupByYear } from '../plan.ts';
	import PlanSkeleton from './PlanSkeleton.svelte';
	import PlanSummary from './PlanSummary.svelte';
	import YearGroup from './YearGroup.svelte';

	interface Props {
		/** `adsceId` of the exam open beside the plan or over it. */
		selected?: number;
		children: Snippet;
	}

	let { selected, children }: Props = $props();
	const hasDetail = $derived(selected !== undefined);

	const data = new StudyPlanData();
	const scope = $derived(pageScope());
	/* Closed: the plan stays to read, and can't be changed any more. */
	const closed = $derived(scope !== undefined && !isOpenCareer(scope.career));
	const several = $derived((scope?.account.careers.length ?? 0) > 1);
	const records = query(() => scope && recordBookRowsQuery(scope));

	/* The path decides whether editing is offered: the page waits for it too, so nothing moves. */
	const pending = $derived(data.status === 'pending' || data.path === undefined);
	const gate = new LoadingGate(() => pending);
	/** The skeleton holds the plan's place from the start; it fades in only after 150 ms. */
	const loading = $derived(pending || gate.visible);

	const plan = $derived(data.plan);
	const updatedAt = $derived(data.updatedAt ? new Date(data.updatedAt) : undefined);
	const stale = $derived(data.error !== undefined && plan !== undefined);
	/** Editing needs a fresh plan: a stale one may predate the plan it would replace. */
	const editable = $derived(data.request !== undefined && !stale);
	/* Edit path is a header action, so whether the window is open never moves the page. */
	const canEdit = $derived(!!plan && editable);
	const windowText = $derived(
		data.path?.windowEnd
			? m.studyplan_window_until({ date: formatDate(data.path.windowEnd, 'long') })
			: m.studyplan_window_open()
	);

	const byCode = $derived(
		new Map(
			(records.data ?? []).flatMap((row) => {
				const item = toLibrettoRow(row);
				return item.code ? [[item.code.toUpperCase(), item] as const] : [];
			})
		)
	);
	const recordOf = (code: string | null): LibrettoRow | undefined =>
		code ? byCode.get(code.toUpperCase()) : undefined;
	const years = $derived(
		plan ? groupByYear(plan.courses, (course) => recordOf(course.code)?.state === 'passed') : []
	);
	const earned = $derived(
		records.data === undefined ? undefined : years.reduce((sum, year) => sum + year.earned, 0)
	);

	/* The subtitle lands complete, once both the plan and the path are known. */
	const subtitleLoading = $derived(
		plan === undefined ? data.status === 'pending' : data.path === undefined
	);
	const subtitle = $derived(
		plan === undefined || data.path === undefined ? undefined : planSubtitle(plan, data.path)
	);

	const editHref = resolve('services/study-plan/edit');
	const planHref = resolve('services/study-plan');
	/* Arrow keys step through the exams in the plan's order. */
	const order = $derived(
		years.flatMap((group) =>
			group.courses.flatMap((course) => {
				const record = recordOf(course.code);
				return record ? [studyPlanExamHref(record.id)] : [];
			})
		)
	);

	let twoPanes = $state<boolean>();
	/* Before ListDetail measures, the size class guesses, so the header never changes after paint. */
	const docked = $derived(twoPanes ?? expanded.current);
	setCourseFrame({
		get docked() {
			return docked;
		},
		back: { href: planHref, label: m.shell_service_study_plan() }
	});
</script>

{#snippet compile()}
	<Button variant="solid" icon={IconPencil} href={editHref}>
		{m.studyplan_compile()}
	</Button>
{/snippet}

{#snippet list()}
	<div class="plan">
		{#if stale && data.error}
			<ErrorState
				variant="stale"
				message={errorMessage(data.error)}
				{updatedAt}
				retrying={data.refreshing}
				onretry={() => void data.retry()}
			/>
		{/if}

		{#if loading}
			<PlanSkeleton />
		{:else if plan}
			<PlanSummary {plan} {years} {earned} />

			<section class="years" aria-label={m.studyplan_years_label()}>
				{#each years as group (group.year)}
					<YearGroup {group} {recordOf} known={records.data !== undefined} />
				{/each}
			</section>
		{:else if plan === null}
			<EmptyState
				size="page"
				icon={IconBookOpen}
				title={m.studyplan_empty_title()}
				body={editable ? m.studyplan_empty_compile_body() : m.studyplan_empty_body()}
				action={editable ? compile : undefined}
			/>
		{:else if data.error}
			<ErrorState
				message={errorMessage(data.error)}
				title={m.studyplan_load_failed()}
				retrying={data.refreshing}
				onretry={() => void data.retry()}
			/>
		{/if}
	</div>
{/snippet}

<svelte:head>
	<title>{m.shell_service_study_plan()} · {m.app_name()}</title>
</svelte:head>

<Page width="dashboard">
	{#if docked || !hasDetail}
		<PageHeader
			title={m.shell_service_study_plan()}
			{subtitle}
			back={{ href: shellHref('services'), label: m.shell_services() }}
			loading={subtitleLoading && { eyebrow: false }}
			meta={several ? careers : undefined}
			pinMeta
		>
			{#snippet actions()}
				{#if canEdit && expanded.current}
					<Button variant="solid" icon={IconPencil} href={editHref} {@attach tooltip(windowText)}>
						{m.studyplan_edit_path()}
					</Button>
				{:else if closed && plan && expanded.current}
					<Button
						variant="solid"
						icon={IconPencil}
						href={editHref}
						unavailable={m.common_career_closed_action()}
					>
						{m.studyplan_edit_path()}
					</Button>
				{/if}
			{/snippet}
		</PageHeader>
		{#snippet careers()}
			{#if scope}<CareerTabs career={scope.career} base={planHref} />{/if}
		{/snippet}
		{#if closed && scope}
			<ClosedCareerBanner
				career={scope.career}
				message={m.common_career_closed_studyplan()}
				base={planHref}
			/>
		{/if}
	{/if}

	{#if hasDetail}
		<ListDetail
			{list}
			detail={children}
			listWidth={440}
			detailMin={448}
			listLabel={m.shell_service_study_plan()}
			detailLabel={m.profile_course_label()}
			current={selected === undefined ? undefined : studyPlanExamHref(selected)}
			items={order}
			closeHref={planHref}
			bind:twoPanes
		/>
	{:else}
		{@render list()}
		{@render children()}
	{/if}
	<!-- An open exam brings its own actions: the plan's give way while it is shown. -->
	{#if (canEdit || (closed && plan)) && !hasDetail}
		<Fab
			icon={IconPencil}
			label={m.studyplan_edit_path()}
			href={editHref}
			unavailable={closed ? m.common_career_closed_action() : undefined}
		/>
	{/if}
</Page>

<style>
	.plan {
		display: grid;
		gap: var(--page-gap);
	}

	.years {
		display: grid;
		gap: var(--sp-6);
	}

	@container page (width >= 1000px) {
		.years {
			grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
			align-items: start;
		}
	}
</style>
