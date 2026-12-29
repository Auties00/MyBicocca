<script lang="ts">
	import { italianTitleCase } from '#lib/format/names.ts';
	import { formatDate } from '#lib/format/dates.ts';
	import { formatCredits } from '#lib/format/numbers.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Grade from '#lib/ui/Grade.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import type { Href } from '#lib/ui/types.ts';
	import type { PrerequisiteStatus } from '../attempts.ts';
	import { rowGrade } from '../format.ts';
	import type { LibrettoRow, YearGroup } from '../transcript.ts';
	import {
		courseHref,
		rowStatus,
		yearAnchor,
		yearFacts,
		yearTitle,
		type RowStatus
	} from './labels.ts';

	interface Props {
		group: YearGroup;
		selected?: number;
		prerequisites?: Record<number, PrerequisiteStatus>;
		/**
		 * Beside the open course: one line each, and a row opens its course beside the list, in place
		 * (`href` says where), rather than on a page of its own.
		 */
		beside?: { href: (row: LibrettoRow) => Href };
	}

	let { group, selected, prerequisites, beside }: Props = $props();

	/* The credits first: beside an open course the line's end goes, and the date is the one to spare. */
	function description(row: LibrettoRow, status: RowStatus): string[] {
		const state =
			row.state === 'passed' && row.date
				? m.profile_passed_on({ date: formatDate(row.date) })
				: status.label;
		return [formatCredits(row.credits), state];
	}
</script>

<div class="year" id={yearAnchor(group.year)}>
	<ListGroup title={yearTitle(group.year)} description={yearFacts(group)}>
		{#each group.rows as row (row.id)}
			{@const status = rowStatus(row, prerequisites)}
			<ListRow
				title={italianTitleCase(row.name)}
				description={description(row, status)}
				icon={status.icon}
				iconTone={status.tone}
				href={beside ? beside.href(row) : courseHref(row)}
				selected={row.id === selected}
				dense={beside !== undefined}
				chevron
				data-sveltekit-replacestate={beside ? '' : undefined}
				data-sveltekit-reset={beside ? 'false' : undefined}
			>
				{#snippet trailing()}
					{#if row.grade || row.state === 'passed'}
						<span class="grade">
							<Grade grade={rowGrade(row.grade, row.state === 'passed')} />
						</span>
					{:else}
						<span class="grade none" aria-hidden="true">—</span>
					{/if}
				{/snippet}
			</ListRow>
		{/each}
	</ListGroup>
</div>

<style>
	.year {
		scroll-margin-block-start: calc(var(--shell-inset-top) + 64px);
	}

	.grade {
		min-inline-size: 2.5ch;
		font-variant-numeric: tabular-nums;
		text-align: end;
		white-space: nowrap;
	}

	.grade.none {
		color: var(--text-subtle);
		font: 600 1.0625rem / 1.2 var(--font-ui);
	}

	/* Under the name (see ListRow) every grade starts where the name does, "30L" and "—" alike. */
	@container (width < 248px) {
		.grade {
			min-inline-size: 0;
		}
	}

	@container (width < 14rem) {
		:global(html[data-large-text]) .grade {
			min-inline-size: 0;
		}
	}
</style>
