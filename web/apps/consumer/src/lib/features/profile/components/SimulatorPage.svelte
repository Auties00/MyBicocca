<script lang="ts">
	import { resolve } from '$app/paths';
	import IconBooks from '~icons/ph/books-duotone';
	import IconRadioOff from '~icons/ph/circle';
	import IconRadioOn from '~icons/ph/radio-button-fill';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import { italianTitleCase } from '#lib/format/names.ts';
	import { formatDate } from '#lib/format/dates.ts';
	import { formatCredits } from '#lib/format/numbers.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import SectionHeader from '#lib/ui/SectionHeader.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import { gradeText } from '../format.ts';
	import { Libretto } from '../libretto.svelte.ts';
	import { profileIsPage, profilePane } from '../pane.svelte.ts';
	import type { AverageKind, SimulationBase } from '../simulator.ts';
	import { groupByYear, type LibrettoRow } from '../transcript.ts';
	import { staleMessage, yearTitle } from './labels.ts';
	import SimulatorPanel from './SimulatorPanel.svelte';
	import { reducedMotion } from '#lib/ui/media.ts';

	interface Props {
		/** The simulator's address in the Profile pane: the average and the exam picked. */
		url: URL;
	}

	let { url }: Props = $props();

	const libretto = new Libretto();

	/** From this board width the panel docks beside the lists (the first container query below). */
	const DOCK_WIDTH = 860;

	let panel = $state<HTMLElement>();
	let boardWidth = $state(0);
	const docked = $derived(boardWidth >= DOCK_WIDTH);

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

	/** The kind and the picked exam live in the address; changing them replaces its entry. */
	function navigate(next: { kind?: AverageKind; exam?: number | null }) {
		const exam = next.exam === undefined ? pickedId : next.exam;
		const query = [
			(next.kind ?? kind) === 'arithmetic' ? 'kind=arithmetic' : undefined,
			exam === null || exam === undefined ? undefined : `exam=${exam}`
		]
			.filter((part) => part !== undefined)
			.join('&');
		const target = query ? resolve(`profile/simulator?${query}`) : resolve('profile/simulator');
		profilePane.show(target);
	}

	function pick(row: LibrettoRow) {
		navigate({ exam: row.id === pickedId ? null : row.id });
		// Stacked, the panel sits above the list, out of sight: bring the result into view.
		if (panel && !docked && row.id !== pickedId) {
			panel.scrollIntoView({ block: 'start', behavior: reducedMotion.current ? 'auto' : 'smooth' });
		}
	}
</script>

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
			<div class="layout">
				<div class="dock" bind:this={panel}>
					{#if libretto.summary === undefined || libretto.rollup === undefined}
						<!-- The panel itself holds the room, unseen: as tall at any text size, so the lists stay put. -->
						<div class="panel-coming" aria-busy="true">
							<div class="room" inert>
								<SimulatorPanel base={coming(kind)} credits="" onkind={() => {}} />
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
							bind:credits
							onkind={(next) => navigate({ kind: next })}
							exam={picked && { name: italianTitleCase(picked.name), credits: picked.credits }}
							onclearexam={() => navigate({ exam: null })}
						/>
					{/if}
				</div>

				<div class="lists">
					{#if pendingYears === undefined || graded === undefined}
						<div class="skeleton-list" aria-busy="true">
							<Skeleton variant="text" width="35%" />
							{#each { length: 6 }, index (index)}
								<Skeleton height="64px" radius="var(--r-sm)" />
							{/each}
						</div>
					{:else}
						{#if pendingYears.length > 0}
							<!-- Still to take, a year at a time: picking one fills its credits in the simulator. -->
							<section class="pending">
								<SectionHeader title={m.profile_pick_title()} />
								{#each pendingYears as group (group.year)}
									<ListGroup title={yearTitle(group.year)} size="sm" level={3}>
										{#each group.rows as row (row.id)}
											<ListRow
												title={italianTitleCase(row.name)}
												description={formatCredits(row.credits)}
												selected={row.id === pickedId}
												onclick={() => pick(row)}
											>
												{#snippet trailing()}
													<span class={['pick', { on: row.id === pickedId }]} aria-hidden="true">
														{#if row.id === pickedId}<IconRadioOn />{:else}<IconRadioOff />{/if}
													</span>
												{/snippet}
											</ListRow>
										{/each}
									</ListGroup>
								{/each}
							</section>
						{/if}
						{#if graded.length > 0}
							<ListGroup
								title={m.profile_graded_exams()}
								description={libretto.rollup
									? m.profile_graded_exams_summary({
											count: libretto.rollup.gradedExams,
											credits: formatCredits(libretto.rollup.gradedCredits)
										})
									: undefined}
							>
								{#each graded as row (row.id)}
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
							</ListGroup>
						{/if}
					{/if}
				</div>
			</div>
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

	.board {
		container: board / inline-size;
	}

	.layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--sp-7);
		align-items: start;
	}

	.dock {
		scroll-margin-block-start: calc(var(--shell-inset-top) + 12px);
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

	.pick {
		display: inline-flex;
		color: var(--text-subtle);
	}

	.pick :global(svg) {
		inline-size: 22px;
		block-size: 22px;
	}

	.pick.on {
		color: var(--accent);
	}

	.grade {
		font: 600 1.0625rem / 1.2 var(--font-ui);
		font-variant-numeric: tabular-nums;
	}

	.grade.laude {
		color: var(--gold);
	}

	/* Wide: the exams on the left, the simulator docked beside them, always in view. */
	@container board (width >= 860px) {
		.layout {
			grid-template-columns: minmax(0, 1fr) minmax(360px, 420px);
		}

		.dock {
			position: sticky;
			inset-block-start: calc(var(--shell-inset-top) + var(--sp-4));
			grid-column: 2;
			grid-row: 1;
		}

		.lists {
			grid-column: 1;
			grid-row: 1;
		}
	}
</style>
