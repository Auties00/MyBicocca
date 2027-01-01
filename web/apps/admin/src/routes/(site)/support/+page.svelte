<script lang="ts">
	import { app } from '#lib/api.ts';
	import { getSite } from '#lib/people/site.svelte.ts';
	import { taken } from '#lib/support/asked.ts';
	import Support from '#lib/support/Support.svelte';

	const site = $derived(getSite()());
	const first = taken();
</script>

{#if site.may('support', 'view')}
	<Support api={app} {first} />
{:else}
	<p>Your tags don't let you look up support codes.</p>
{/if}

<style>
	p {
		padding: 40px 20px;
		color: var(--text-muted);
		font: var(--type-ui);
		text-align: center;
	}
</style>
