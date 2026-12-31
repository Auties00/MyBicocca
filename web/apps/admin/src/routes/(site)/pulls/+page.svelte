<script lang="ts">
	import { getSite } from '#lib/people/site.svelte.ts';
	import Pulls from '#lib/pulls/Pulls.svelte';
	import { openPulls } from '#lib/pulls/pulls.svelte.ts';

	const site = $derived(getSite()());
</script>

{#if site.may('pulls', 'view')}
	<Pulls pulls={openPulls()} />
{:else}
	<p>Your tags don't let you see the pull requests.</p>
{/if}

<style>
	p {
		padding: 40px 20px;
		color: var(--text-muted);
		font: var(--type-ui);
		text-align: center;
	}
</style>
