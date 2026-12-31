<script lang="ts">
	import type { Snippet } from 'svelte';
	import { getSite } from '#lib/people/site.svelte.ts';

	let { children }: { children: Snippet } = $props();

	const site = $derived(getSite()());
</script>

{#if site.may('insights', 'view')}
	{@render children()}
{:else}
	<p>Your tags don't let you see how the app does.</p>
{/if}

<style>
	p {
		padding: 40px 20px;
		color: var(--text-muted);
		font: var(--type-ui);
		text-align: center;
	}
</style>
