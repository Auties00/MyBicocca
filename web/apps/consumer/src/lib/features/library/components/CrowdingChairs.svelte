<script lang="ts">
	import IconArmchair from '~icons/ph/armchair';
	import IconArmchairFill from '~icons/ph/armchair-fill';
	import { m } from '#lib/paraglide/messages.js';
	import { crowdLabel } from '../format.ts';
	import { occupancyLevel } from '../model.ts';

	interface Props {
		/** 0–100; null while the library is closed or doesn't say. */
		percent: number | null;
	}

	let { percent }: Props = $props();

	const level = $derived(percent === null ? undefined : occupancyLevel(percent));
	const taken = $derived(level === undefined ? 0 : level === 'low' ? 1 : level === 'mid' ? 2 : 3);
	const label = $derived(
		percent === null ? m.library_crowded_unavailable() : crowdLabel(percent).toLocaleLowerCase()
	);
</script>

<!-- One chair for a quiet library, three for a full one. -->
<span class={['chairs', level]} role="img" aria-label={m.library_crowding({ level: label })}>
	{#each { length: 3 }, index (index)}
		{#if index < taken}
			<IconArmchairFill aria-hidden="true" />
		{:else}
			<IconArmchair class="free" aria-hidden="true" />
		{/if}
	{/each}
</span>

<style>
	.chairs {
		display: inline-flex;
		flex: none;
		gap: 3px;
		color: var(--text-subtle);
	}

	.chairs :global(svg) {
		inline-size: 20px;
		block-size: 20px;
	}

	.low {
		color: var(--success);
	}

	.mid {
		color: var(--warning);
	}

	.high {
		color: var(--danger);
	}

	.low :global(.free),
	.mid :global(.free) {
		opacity: 0.45;
	}
</style>
