<script lang="ts">
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import IconChecks from '~icons/ph/checks';
	import { academicYearLabel } from '#lib/data/academicYear.ts';
	import SwipeTabs from '#lib/features/services/components/SwipeTabs.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import FilterChip from '#lib/ui/FilterChip.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import Sections from '#lib/ui/Sections.svelte';
	import { archiveByYear } from '../model.ts';
	import type { Results } from '../results.svelte.ts';
	import ArchiveRow from './ArchiveRow.svelte';
	import PendingCard from './PendingCard.svelte';

	interface Props {
		results: Results;
		/** The result open beside the list. */
		selected?: string;
		/** Beside a detail pane: hides trailing chevrons so titles keep the width. */
		beside?: boolean;
	}

	let { results, selected, beside = false }: Props = $props();

	const split = $derived(results.split);
	const years = $derived(archiveByYear(results.archive));
</script>

<SwipeTabs>
	<Sections
		label={m.results_title()}
		sections={[
			{
				id: 'pending',
				title: m.results_pending_heading(),
				count: split.pending.length,
				content: pending
			},
			...(split.archived.length > 0
				? [
						{
							id: 'archive',
							title: m.results_archive_heading(),
							count: split.archived.length,
							content: archive
						}
					]
				: [])
		]}
	/>
</SwipeTabs>

{#snippet pending()}
	{#if split.pending.length > 0}
		<ul class="cards" role="list">
			{#each split.pending as result (result.id)}
				<li><PendingCard {result} selected={result.id === selected} {beside} /></li>
			{/each}
		</ul>
	{:else}
		<!-- The same empty state as every list's, in the tone of a good outcome. -->
		<EmptyState icon={IconChecks} tone="success" title={m.results_nothing_to_decide()} />
	{/if}
{/snippet}

{#snippet archive()}
	{#if results.absences > 0}
		<div class="filters">
			<FilterChip
				label={m.results_hide_absences()}
				count={results.absences}
				bind:selected={results.hideAbsences}
			/>
		</div>
	{/if}
	{#if years.length === 0}
		<p class="only-absences">{m.results_only_absences()}</p>
	{/if}
	{#each years as group (group.year)}
		{@const label = group.year === null ? m.results_year_undated() : academicYearLabel(group.year)}
		<div class="year">
			<h3 class="year-label">{label}</h3>
			<ListGroup {label} level={3}>
				{#each group.results as result (result.id)}
					<ArchiveRow {result} selected={result.id === selected} {beside} />
				{/each}
			</ListGroup>
		</div>
	{/each}
{/snippet}

<style>
	.cards {
		display: grid;
		gap: var(--sp-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.filters {
		display: flex;
		flex-wrap: wrap;
		gap: var(--sp-2);
		margin-block-start: calc(-1 * var(--sp-1));
	}

	/* With large text the narrow list holds it on two lines: the count stays in view. */
	.filters > :global(button) {
		max-inline-size: 100%;
		white-space: normal;
		text-align: start;
	}

	.only-absences {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.year {
		display: grid;
		gap: var(--sp-2);
	}

	.year-label {
		padding-inline: 4px;
		color: var(--text-muted);
		font: var(--type-overline);
		letter-spacing: var(--track-overline);
		font-variant-numeric: tabular-nums;
	}
</style>
