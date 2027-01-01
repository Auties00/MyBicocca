<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import IconWorks from '~icons/material-symbols/check';
	import IconQuiet from '~icons/material-symbols/bedtime';
	import IconTroubled from '~icons/material-symbols/warning';
	import IconDown from '~icons/material-symbols/close';
	import ShapeBadge from '#lib/ui/ShapeBadge.svelte';
	import type { Health } from './health.ts';
	import Self from './HealthBadge.svelte';

	/** How one service does; the words next to it have to say the same. */
	let { health, size = 40 }: { health: Health; size?: number } = $props();

	const LOOKS = {
		works: { shape: 'cookie9', icon: IconWorks },
		quiet: { shape: 'cookie6', icon: IconQuiet },
		troubled: { shape: 'sunny', icon: IconTroubled },
		down: { shape: 'softBurst', icon: IconDown }
	} as const;
</script>

<span class={health}><ShapeBadge {...LOOKS[health]} {size} /></span>

{#snippet preview()}
	<div style="display: flex; gap: 12px">
		{#each ['works', 'troubled', 'down', 'quiet'] as const as one (one)}<Self health={one} />{/each}
	</div>
{/snippet}

<style>
	span {
		display: grid;
	}

	.works {
		--shape: #15462b;
		--ink: var(--success);
	}

	.quiet {
		--shape: #381e29;
		--ink: var(--text-muted);
	}

	.troubled {
		--shape: #55410f;
		--ink: var(--figure-fair);
	}

	.down {
		--shape: #8a3415;
		--ink: #ffe3d8;
	}
</style>
