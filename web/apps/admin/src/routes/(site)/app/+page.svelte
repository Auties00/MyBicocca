<script lang="ts">
	import App from '#lib/app/App.svelte';
	import { openInsights } from '#lib/app/source.svelte.ts';
	import { getSite } from '#lib/people/site.svelte.ts';

	const site = $derived(getSite()());
</script>

{#if site.may('insights', 'view')}
	<App insights={openInsights()} />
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
