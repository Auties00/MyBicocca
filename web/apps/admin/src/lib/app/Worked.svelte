<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Usage } from '@mybicocca/lab-server/protocol';
	import { tooltip } from '#lib/ui/tooltip.svelte.ts';
	import { change, tried } from './overview.ts';
	import { percent } from './words.ts';
	import Self from './Worked.svelte';

	/** How often something worked, and whether that got better or worse. */
	let { journey }: { journey: Usage['journeys'][number] } = $props();

	const all = $derived(tried(journey));
	const points = $derived(change(journey));
</script>

<div class="worked figures">
	<span class="meter" aria-hidden="true">
		<i style:inline-size="{all ? (100 * journey.ok) / all : 0}%"></i>
	</span>
	<span class="share">{percent(journey.ok, all)}</span>
	{#if points !== 0}
		<span
			class={points < 0 ? 'worse' : 'better'}
			{@attach tooltip(() => ({
				text: `${percent(journey.before!.ok, tried(journey.before!))} worked in the 7 days before`
			}))}
		>
			{points < 0 ? '▼' : '▲'}
			{Math.abs(points).toFixed(0)}
			<span class="sr-only">points {points < 0 ? 'worse' : 'better'}</span>
		</span>
	{/if}
</div>

{#snippet preview()}
	{@const some = { times: 100, cancelled: 0, medianMs: null, slowMs: null }}
	{#each [[100, 100], [74, 98], [96, 81]] as [ok, before] (ok)}
		<Self
			journey={{ name: 'mensa_order', ...some, ok, before: { ...some, ok: before }, fault: null }}
		/>
	{/each}
{/snippet}

<style>
	.worked {
		display: flex;
		align-items: center;
		gap: var(--worked-gap, 10px);
		font: var(--worked-font, var(--type-ui));
		white-space: nowrap;
	}

	.meter {
		inline-size: var(--meter, 72px);
		block-size: var(--meter-thick, 6px);
		border-radius: 99px;
		background: var(--track);
		overflow: clip;
	}

	i {
		display: block;
		block-size: 100%;
		background: var(--accent);
		transition: inline-size var(--spatial);
	}

	.share {
		min-inline-size: 3.5em;
		text-align: end;
	}

	/* At the end where there is room for it, else before the rest, which then stays in line. */
	.worse,
	.better {
		order: var(--change-order, 0);
	}

	.worse {
		color: var(--danger);
	}

	.better {
		color: var(--success);
	}
</style>
