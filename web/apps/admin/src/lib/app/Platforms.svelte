<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import { PLATFORMS, type Platform } from '@mybicocca/lab-server/protocol';
	import Button from '#lib/ui/Button.svelte';
	import Self from './Platforms.svelte';
	import { PLATFORM_NAMES } from './words.ts';

	/** Of which of the apps the numbers below are; null is all of them. */
	let { only = $bindable(null) }: { only?: Platform | null } = $props();
</script>

<div role="group" aria-label="Platform">
	{#each [null, ...PLATFORMS] as p (p)}
		<Button variant="quiet" pressed={only === p} onclick={() => (only = p)}>
			{p ? PLATFORM_NAMES[p] : 'All'}
		</Button>
	{/each}
</div>

{#snippet preview()}
	<Self />
{/snippet}

<style>
	div {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}
</style>
