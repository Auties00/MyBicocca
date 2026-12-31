<script lang="ts">
	import Announcements from '#lib/announcements/Announcements.svelte';
	import { app, deeds } from '#lib/api.ts';
	import { getSite } from '#lib/people/site.svelte.ts';

	const site = $derived(getSite()());
</script>

{#if site.may('announcements', 'view')}
	<Announcements
		api={app}
		{deeds}
		profiles={site.profiles}
		editable={site.may('announcements', 'edit')}
	/>
{:else}
	<p>Your tags don't let you see the announcements.</p>
{/if}

<style>
	p {
		padding: 40px 20px;
		color: var(--text-muted);
		font: var(--type-ui);
		text-align: center;
	}
</style>
