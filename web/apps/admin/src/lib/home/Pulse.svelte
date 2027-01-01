<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import { demoInsights } from '#lib/app/demo.ts';
	import Self from './Pulse.svelte';
	import { overall, type Bar, type Mood } from '#lib/app/overall.ts';

	interface Props {
		bars: readonly Bar[];
		ends: readonly [string, string];
		mood: Mood;
	}

	/** How much the services were asked, hour by hour or day by day, and when one of them failed. */
	let { bars, ends, mood }: Props = $props();

	const most = $derived(Math.max(1, ...bars.map((b) => b.all)));
	const bad = $derived(bars.filter((b) => b.trouble).length);
	const label = $derived(
		`Requests from ${ends[0]} until ${ends[1]}` +
			(bad > 0 ? `; a service failed in ${bad} of ${bars.length} parts` : '')
	);
</script>

<figure class={mood}>
	<div role="img" aria-label={label}>
		{#each bars as { at, all, trouble } (at)}
			<span class={{ trouble, none: all === 0 }}>
				<i style:block-size={all > 0 ? `${Math.max(14, (100 * all) / most)}%` : undefined}></i>
			</span>
		{/each}
	</div>
	<figcaption aria-hidden="true"><span>{ends[0]}</span><span>{ends[1]}</span></figcaption>
</figure>

{#snippet preview()}
	<div style="display: flex; flex-wrap: wrap; gap: 24px">
		{#each [undefined, 'calm'] as const as state (state)}
			{@const { services } = demoInsights(state)}
			<div
				style="display: grid; inline-size: 300px; block-size: 110px"
				{@attach () => void services.look()}
			>
				{#if services.found}<Self {...overall(services.found)} />{/if}
			</div>
		{/each}
	</div>
{/snippet}

<style>
	figure {
		display: grid;
		grid-template-rows: minmax(0, 1fr) auto;
		gap: 6px;
	}

	div {
		display: flex;
		gap: 2.5px;
		min-block-size: 44px;
	}

	div > span {
		display: flex;
		flex: 1;
		align-items: end;
		border-radius: 99px;
	}

	i {
		flex: 1;
		transition:
			block-size var(--spatial),
			background-color var(--effects);
		border-radius: 99px;
		background: color-mix(in srgb, var(--success) 80%, transparent);
	}

	.quiet i {
		background: color-mix(in srgb, var(--text-muted) 65%, transparent);
	}

	.none > i {
		block-size: 4px;
		background: var(--track);
	}

	/* Also seen without colours: the whole column is filled. */
	.trouble {
		overflow: clip;
		background: color-mix(in srgb, var(--danger-container) 70%, transparent);
	}

	.trouble > i {
		background: var(--danger-solid);
	}

	figcaption {
		display: flex;
		justify-content: space-between;
	}
</style>
