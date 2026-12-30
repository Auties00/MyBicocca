<script lang="ts">
	import IconRadioOff from '~icons/ph/circle';
	import IconRadioOn from '~icons/ph/radio-button-fill';
	import { italianTitleCase } from '#lib/format/names.ts';
	import { formatCredits } from '#lib/format/numbers.ts';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import type { LibrettoRow, YearGroup } from '../transcript.ts';
	import { yearTitle } from './labels.ts';

	interface Props {
		/** What is left to take, by year. */
		years: readonly YearGroup[];
		pickedId?: number;
		onpick: (row: LibrettoRow) => void;
	}

	let { years, pickedId, onpick }: Props = $props();
</script>

<!-- Picking one fills its credits in the simulator; picking it again lets go of it. -->
<div class="choices">
	{#each years as group (group.year)}
		<ListGroup title={yearTitle(group.year)} size="sm" level={3}>
			{#each group.rows as row (row.id)}
				<ListRow
					title={italianTitleCase(row.name)}
					description={formatCredits(row.credits)}
					selected={row.id === pickedId}
					onclick={() => onpick(row)}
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
</div>

<style>
	.choices {
		display: grid;
		gap: var(--sp-4);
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
</style>
