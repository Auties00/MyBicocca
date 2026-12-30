<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import { goto, snapshot } from '$app/navigation';
	import { resolve } from '$app/paths';
	import IconBookOpen from '~icons/ph/book-open-text-duotone';
	import IconFoldAll from '~icons/ph/arrows-in-line-vertical';
	import IconOpenAll from '~icons/ph/arrows-out-line-vertical';
	import IconPencil from '~icons/ph/pencil-simple-line';
	import { isOpenCareer } from '#lib/data/careers.ts';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import { query } from '#lib/data/query.svelte.ts';
	import CareerTabs from '#lib/features/careers/CareerTabs.svelte';
	import ClosedCareerBanner from '#lib/features/careers/ClosedCareerBanner.svelte';
	import { pageScope } from '#lib/features/careers/scope.svelte.ts';
	import { setCourseFrame } from '#lib/features/profile/courseFrame.ts';
	import { YearFolds } from '#lib/features/profile/folds.svelte.ts';
	import { recordBookRowsQuery } from '#lib/features/profile/queries.ts';
	import { toLibrettoRow, type LibrettoRow } from '#lib/features/profile/transcript.ts';
	import ReloadButton from '#lib/ui/ReloadButton.svelte';
	import { pageKey } from '#lib/features/services/pageKey.svelte.ts';
	import { formatDate } from '#lib/format/dates.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { shellHref } from '#lib/shell/nav.ts';
	import Button from '#lib/ui/Button.svelte';
	import { centreRow } from '#lib/ui/centreRow.ts';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import { LoadingGate } from '#lib/ui/loadingGate.svelte.ts';
	import ListDetail from '#lib/ui/ListDetail.svelte';
	import { compact, expanded, panesSplit } from '#lib/ui/media.ts';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import PullToRefresh from '#lib/ui/PullToRefresh.svelte';
	import { StudyPlanData } from '../data.svelte.ts';
	import { planSubtitle } from '../labels.ts';
	import { studyPlanExamHref } from '../links.ts';
	import { groupByYear, openYears } from '../plan.ts';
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
	const canEdit = $derived(!!plan && editable);
	const until = $derived(
		canEdit && data.path?.windowEnd
			? m.studyplan_edit_until({ date: formatDate(data.path.windowEnd, 'long') })
			: undefined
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

	/*
	 * In one column the plan is several windows long: its years open and close, the current one open by
	 * itself. In columns, from 860 px of place, all of it is read at once. Where a browser cannot draw the
	 * columns the years fold at every width.
	 */
	const COLUMNS_FROM = 860;
	let planWidth = $state(0);
	const folds = $derived(
		planWidth === 0 ? compact.current : planWidth < COLUMNS_FROM || !panesSplit
	);
	const yearNumbers = $derived(years.map(({ year }) => year));
	const yearFolds = new YearFolds(() => {
		const open = openYears(years, scope?.career.courseYear);
		return selectedYear === undefined ? open : new Set([selectedYear]);
	});
	const allOpen = $derived(yearNumbers.every((year) => yearFolds.isOpen(year)));
	const selectedYear = $derived(
		selected === undefined
			? undefined
			: years.find(({ courses }) => courses.some(({ code }) => recordOf(code)?.id === selected))
					?.year
	);
	snapshot({
		capture: () => yearFolds.capture(),
		restore: (state: [number, boolean][]) => yearFolds.restore(state)
	});

	/* The year of a course is open beside it, and still open on the way back to the plan. */
	let left: number | undefined;
	$effect(() => {
		if (selectedYear !== undefined) yearFolds.set(selectedYear, true);
	});
	$effect(() => {
		const from = left;
		left = selected;
		if (selected !== undefined || from === undefined) return;
		void tick().then(() => {
			const row = listNode?.querySelector<HTMLElement>(
				`a[href="${CSS.escape(studyPlanExamHref(from))}"]`
			);
			if (!row) return;
			const { top, bottom } = row.getBoundingClientRect();
			if (top < 0 || bottom > window.innerHeight) row.scrollIntoView({ block: 'center' });
		});
	});

	/* The subtitle lands complete, once both the plan and the path are known. */
	const subtitleLoading = $derived(
		plan === undefined ? data.status === 'pending' : data.path === undefined
	);
	const subtitle = $derived(
		plan === undefined || data.path === undefined ? undefined : planSubtitle(plan, data.path)
	);

	const refreshing = $derived(data.refreshing || records.refreshing);
	const refresh = () => Promise.all([data.retry(), records.refresh()]);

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

	pageKey(
		() =>
			canEdit && {
				key: 'e',
				label: m.studyplan_edit_path(),
				run: () => goto(editHref)
			}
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

	/* A course opened by a link can sit far down the plan: its row comes into view once, centred. */
	let listNode = $state<HTMLElement>();
	let revealed = false;
	$effect(() => {
		if (revealed || !twoPanes || !listNode || selected === undefined || loading) return;
		if (!records.data) return;
		revealed = true;
		/* The list's pane, which scrolls on its own beside the detail. */
		const pane = listNode.closest<HTMLElement>('[data-tab-scroll]');
		if (pane) centreRow(pane, studyPlanExamHref(selected));
	});
</script>

{#snippet compile()}
	<Button variant="solid" icon={IconPencil} href={editHref}>
		{m.studyplan_compile()}
	</Button>
{/snippet}

<!-- A rare act, and only while the window is open: it stands at the end of the plan's card. -->
{#snippet edit()}
	{#if until}<span class="until">{until}</span>{/if}
	<Button
		icon={IconPencil}
		href={editHref}
		aria-keyshortcuts="e"
		unavailable={closed ? m.common_career_closed_action() : undefined}
	>
		{m.studyplan_edit_path()}
	</Button>
{/snippet}

{#snippet list()}
	<div class="plan" bind:this={listNode} bind:clientWidth={planWidth}>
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
			<PlanSummary {plan} {years} {earned} edit={canEdit || closed ? edit : undefined} />

			<section class={['years', { folds }]} aria-label={m.studyplan_years_label()}>
				{#if folds && years.length > 1}
					<div class="all">
						<Button
							variant="ghost"
							size="sm"
							icon={allOpen ? IconFoldAll : IconOpenAll}
							onclick={() => yearFolds.setAll(yearNumbers, !allOpen)}
						>
							{allOpen ? m.profile_years_collapse() : m.profile_years_expand()}
						</Button>
					</div>
				{/if}
				{#each years as group (group.year)}
					<YearGroup
						{group}
						{recordOf}
						known={records.data !== undefined}
						{selected}
						beside={twoPanes === true && hasDetail}
						{folds}
						bind:open={
							() => yearFolds.isOpen(group.year), (open) => yearFolds.set(group.year, open)
						}
					/>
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

<!-- Below 1024 px a pull reloads, in place of the button. -->
<PullToRefresh onrefresh={refresh} {refreshing}>
	<Page width="dashboard">
		{#if docked || !hasDetail}
			<PageHeader
				title={m.shell_service_study_plan()}
				{subtitle}
				back={{ href: shellHref('services'), label: m.shell_services() }}
				loading={subtitleLoading && { eyebrow: false }}
				meta={several ? careers : undefined}
				pinMeta
				iconActions
			>
				{#snippet actions()}
					<ReloadButton onrefresh={refresh} {refreshing} disabled={loading} />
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
	</Page>
</PullToRefresh>

<style>
	.plan {
		display: grid;
		gap: var(--page-gap);
	}

	.years {
		display: grid;
		gap: var(--sp-6);
	}

	.until {
		flex: 1 1 14rem;
		color: var(--text-muted);
		font: var(--type-meta);
		text-wrap: pretty;
	}

	/* Folded, the years are cards of one list. */
	.folds {
		gap: var(--sp-3);
	}

	.all {
		display: flex;
		justify-content: flex-end;
		/* Its words end where the cards do, and it takes no line of its own from the gap above. */
		margin-block-start: calc(-1 * var(--sp-3));
		margin-inline-end: -10px;
	}

	@container page (width >= 860px) {
		.years:not(.folds) {
			grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
			align-items: start;
		}
	}

	/* On paper blocks: from the second sheet of a grid on Firefox prints no icon (ListDetail). The years
	   stay one, which keeps each together: as a block it left their headings alone at a sheet’s foot. */
	@media print {
		@supports (-moz-appearance: none) {
			.plan {
				display: block;
			}

			.plan > :global(* + *) {
				margin-block-start: var(--page-gap);
			}
		}
	}
</style>
