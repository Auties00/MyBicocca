<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import IconWorks from '~icons/ph/check-circle-fill';
	import IconQuiet from '~icons/ph/moon-fill';
	import IconTroubled from '~icons/ph/warning-fill';
	import IconDown from '~icons/ph/x-circle-fill';
	import type { Health } from './health.ts';
	import Self from './HealthIcon.svelte';

	/** The words next to it have to say the same. */
	let { health, size = 20 }: { health: Health; size?: number } = $props();

	const ICONS = { works: IconWorks, quiet: IconQuiet, troubled: IconTroubled, down: IconDown };
	const Icon = $derived(ICONS[health]);
</script>

<span class={health} style:--size="{size}px"><Icon aria-hidden="true" /></span>

{#snippet preview()}
	<div style="display: flex; gap: 12px">
		{#each ['works', 'troubled', 'down', 'quiet'] as const as one (one)}<Self health={one} />{/each}
	</div>
{/snippet}

<style>
	span {
		display: inline-grid;
		flex: none;
		color: var(--text-muted);
	}

	span > :global(svg) {
		inline-size: var(--size);
		block-size: var(--size);
	}

	.works {
		color: var(--success);
	}

	.troubled {
		color: var(--warning-graphic);
	}

	.down {
		color: var(--danger-solid);
	}
</style>
