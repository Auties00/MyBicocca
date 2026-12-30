<script lang="ts">
	import { resolve } from '$app/paths';
	import IconBooks from '~icons/ph/books-duotone';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import { italianTitleCase } from '#lib/format/names.ts';
	import { formatDate } from '#lib/format/dates.ts';
	import { formatCredits } from '#lib/format/numbers.ts';
	import SwipeTabs from '#lib/features/services/components/SwipeTabs.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import SectionHeader from '#lib/ui/SectionHeader.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import Tabs from '#lib/ui/Tabs.svelte';
	import { gradeText } from '../format.ts';
	import { Libretto } from '../libretto.svelte.ts';
	import { profileIsPage, profilePane } from '../pane.svelte.ts';
	import type { AverageKind, SimulationBase } from '../simulator.ts';
	import { groupByYear, type LibrettoRow } from '../transcript.ts';
	import ExamChoices from './ExamChoices.svelte';
	import ExamPicker from './ExamPicker.svelte';
	import { staleMessage } from './labels.ts';
	import SimulatorPanel, { type SimulatorForm } from './SimulatorPanel.svelte';
	import YearSection from './YearSection.svelte';
	import { expanded, printed } from '#lib/ui/media.ts';

	/** The simulator itself, and the exams its average comes from (`?view=graded`). */
	type View = 'simulate' | 'graded';

	interface Props {
		/** The simulator's address in the Profile pane: the average and the exam picked. */
		url: URL;
	}

	let { url }: Props = $props();

	const libretto = new Libretto();

	/** From this board width the card stands beside the lists; narrower, the two are tabs. */
	const DOCK_WIDTH = 860;

	let boardWidth = $state(0);
	/* Before it is measured, which is before anything is painted: a desktop's page. */
	const docked = $derived(
		boardWidth === 0 ? expanded.current && profileIsPage() : boardWidth >= DOCK_WIDTH
	);
	const view = $derived<View>(url.searchParams.get('view') === 'graded' ? 'graded' : 'simulate');
	let form = $state<SimulatorForm>({ grade: '', laude: false, target: '' });
	let gradedOpen = $state(false);

	const kind = $derived<AverageKind>(
		url.searchParams.get('kind') === 'arithmetic' ? 'arithmetic' : 'weighted'
	);
	const pickedId = $derived(Number(url.searchParams.get('exam')) || undefined);

	const base = $derived<SimulationBase>({
		kind,
		current:
			(kind === 'weighted'
				? libretto.summary?.weightedAverage
				: libretto.summary?.arithmeticAverage) ?? null,
		rollup: libretto.rollup ?? null
	});

	/** Stands in while the average loads: with one, the panel has all the lines it will have. */
	const coming = (kind: AverageKind): SimulationBase => ({
		kind,
		current: 27,
		rollup: { gradedExams: 10, gradeSum: 270, weightedGradeSum: 2700, gradedCredits: 100 }
	});

	/** What is left to take, by degree year: the exams the next grade can come from. */
	const pendingYears = $derived(
		libretto.plan && groupByYear(libretto.plan.filter((row) => row.state !== 'passed'))
	);
	const pending = $derived(pendingYears?.flatMap((group) => group.rows));
	/** The graded exams Esse3 averages, the whole career's, most recent first. */
	const graded = $derived(
		libretto.all
			?.filter((row) => row.state === 'passed' && row.grade !== null)
			.sort((a, b) => (b.date?.toString() ?? '').localeCompare(a.date?.toString() ?? ''))
	);
	const picked = $derived(pending?.find((row) => row.id === pickedId));

	/* A picked exam fills in its credits; typing over them keeps the typed ones until the next pick. */
	let credits = $derived(picked ? String(Math.round(picked.credits)) : '');

	/** The kind, the picked exam and the open tab live in the address; changing them replaces its entry. */
	function navigate(next: { kind?: AverageKind; exam?: number | null; view?: View }) {
		const exam = next.exam === undefined ? pickedId : next.exam;
		const query = [
			(next.kind ?? kind) === 'arithmetic' ? 'kind=arithmetic' : undefined,
			exam === null || exam === undefined ? undefined : `exam=${exam}`,
			(next.view ?? view) === 'graded' ? 'view=graded' : undefined
		]
			.filter((part) => part !== undefined)
			.join('&');
		const target = query ? resolve(`profile/simulator?${query}`) : resolve('profile/simulator');
		profilePane.show(target);
	}

	const pick = (row: LibrettoRow) => navigate({ exam: row.id === pickedId ? null : row.id });

	const gradedFacts = $derived(
		libretto.rollup && [
			m.profile_graded_exams_count({ count: libretto.rollup.gradedExams }),
			formatCredits(libretto.rollup.gradedCredits)
		]
	);
</script>

{#snippet picker()}
	<ExamPicker
		years={pendingYears ?? []}
		{picked}
		onpick={(row) => navigate({ exam: row?.id ?? null })}
	/>
{/snippet}

{#snippet simulate()}
	{#if libretto.summary === undefined || libretto.rollup === undefined}
		<!-- The panel itself holds the room, unseen: as tall at any text size, so nothing moves after. -->
		<div class="panel-coming" aria-busy="true">
			<div class="room" inert>
				<SimulatorPanel
					base={coming(kind)}
					form={{ grade: '', laude: false, target: '' }}
					credits=""
					picker={docked ? undefined : picker}
					onkind={() => {}}
				/>
			</div>
			<div class="panel-skeleton">
				<Skeleton height="44px" radius="var(--r-pill)" />
				<Skeleton variant="text" width="40%" />
				<Skeleton height="56px" width="60%" />
				<Skeleton height="100%" radius="var(--r-sm)" />
				<Skeleton height="100%" radius="var(--r-sm)" />
			</div>
		</div>
	{:else}
		<SimulatorPanel
			{base}
			bind:form
			bind:credits
			picker={docked || pending?.length === 0 ? undefined : picker}
			onkind={(next) => navigate({ kind: next })}
			exam={picked && { name: italianTitleCase(picked.name), credits: picked.credits }}
			onclearexam={() => navigate({ exam: null })}
		/>
	{/if}
{/snippet}

{#snippet gradedRows()}
	{#each graded ?? [] as row (row.id)}
		<ListRow
			title={italianTitleCase(row.name)}
			description={row.date
				? [formatCredits(row.credits), formatDate(row.date)]
				: formatCredits(row.credits)}
		>
			{#snippet trailing()}
				{#if row.grade}
					<span class={['grade', { laude: row.grade.cumLaude }]}>
						<span aria-hidden="true">{gradeText(row.grade)}</span>
						<span class="sr-only">{gradeText(row.grade, true)}</span>
					</span>
				{/if}
			{/snippet}
		</ListRow>
	{/each}
{/snippet}

{#snippet listSkeleton()}
	<div class="skeleton-list" aria-busy="true">
		<Skeleton variant="text" width="35%" />
		{#each { length: 6 }, index (index)}
			<Skeleton height="64px" radius="var(--r-sm)" />
		{/each}
	</div>
{/snippet}

<div class="simulator">
	{#if libretto.staleError}
		<ErrorState
			variant="stale"
			message={staleMessage(libretto.staleError)}
			updatedAt={libretto.updatedAt}
			onretry={libretto.refresh}
			retrying={libretto.refreshing}
		/>
	{/if}

	<!-- Projections start from Esse3's average over the libretto's rows: both are needed. -->
	{#if libretto.failed || libretto.statsFailed}
		{@const error = libretto.error ?? libretto.statsError}
		<ErrorState
			title={libretto.failed ? m.profile_load_error() : m.profile_stats_error()}
			message={error ? errorMessage(error) : m.profile_refresh_error()}
			onretry={libretto.refresh}
			retrying={libretto.refreshing}
		/>
	{:else if libretto.summary && base.current === null && graded?.length === 0}
		<!-- Every projection starts from an average: without one the form would answer nothing. -->
		<EmptyState
			size={profileIsPage() ? 'page' : 'section'}
			icon={IconBooks}
			title={m.profile_hyp_no_average()}
		>
			{#snippet action()}
				<Button href={resolve('services/study-plan')}>{m.profile_libretto_empty_action()}</Button>
			{/snippet}
		</EmptyState>
	{:else}
		<div class="board" bind:clientWidth={boardWidth}>
			{#if docked || printed.current}
				<div class={['layout', { docked }]}>
					<div class="dock">{@render simulate()}</div>
					<div class="lists">
						{#if pendingYears === undefined || graded === undefined}
							{@render listSkeleton()}
						{:else}
							{#if docked && pendingYears.length > 0}
								<section class="pending">
									<SectionHeader title={m.profile_pick_title()} />
									<ExamChoices years={pendingYears} {pickedId} onpick={pick} />
								</section>
							{/if}
							{#if graded.length > 0}
								<YearSection
									title={m.profile_graded_exams()}
									facts={gradedFacts ?? []}
									folds
									bind:open={gradedOpen}
								>
									{@render gradedRows()}
								</YearSection>
							{/if}
						{/if}
					</div>
				</div>
			{:else}
				<SwipeTabs>
					<Tabs
						items={[
							{ value: 'simulate', label: m.profile_simulator_tab() },
							{
								value: 'graded',
								label: m.profile_graded_tab(),
								count: libretto.rollup?.gradedExams
							}
						]}
						value={view}
						label={m.profile_simulator_title()}
						fill
						onchange={(next) => navigate({ view: next })}
					>
						{#snippet panel(open)}
							<div class="tab">
								{#if open === 'simulate'}
									{@render simulate()}
								{:else if graded === undefined}
									{@render listSkeleton()}
								{:else}
									<ListGroup label={m.profile_graded_exams()}>{@render gradedRows()}</ListGroup>
								{/if}
							</div>
						{/snippet}
					</Tabs>
				</SwipeTabs>
			{/if}
		</div>
	{/if}
</div>

<style>
	.simulator {
		display: grid;
		gap: var(--sp-5);
	}

	.pending {
		display: grid;
		gap: var(--sp-3);
	}

	.tab {
		padding-block-start: var(--sp-4);
	}

	.layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--sp-7);
		align-items: start;
	}

	.lists,
	.skeleton-list,
	.panel-skeleton {
		display: grid;
		gap: var(--sp-6);
	}

	.skeleton-list {
		gap: 2px;
	}

	.panel-coming {
		position: relative;
	}

	.room {
		visibility: hidden;
	}

	/* The bars over it: the last two take what the panel leaves them. */
	.panel-skeleton {
		position: absolute;
		inset: 0;
		grid-template-rows: auto auto auto minmax(0, 1fr) minmax(0, 1.6fr);
		gap: var(--sp-4);
		padding: var(--sp-5);
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--inner-light);
	}

	.grade {
		font: 600 1.0625rem / 1.2 var(--font-ui);
		font-variant-numeric: tabular-nums;
	}

	.grade.laude {
		color: var(--gold);
	}

	/* Wide: the exams on the left, the simulator docked beside them, always in view. */
	.docked {
		grid-template-columns: minmax(0, 1fr) minmax(360px, 420px);
	}

	.docked > .dock {
		position: sticky;
		inset-block-start: calc(var(--shell-inset-top) + var(--sp-4));
		grid-column: 2;
		grid-row: 1;
	}

	.docked > .lists {
		grid-column: 1;
		grid-row: 1;
	}
</style>
