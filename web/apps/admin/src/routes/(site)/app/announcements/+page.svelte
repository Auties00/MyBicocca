<script lang="ts">
	import Announcements from '#lib/announcements/Announcements.svelte';
	import { app, deeds } from '#lib/api.ts';
	import { openInsights } from '#lib/app/source.svelte.ts';
	import { getSite } from '#lib/people/site.svelte.ts';

	const site = $derived(getSite()());
</script>

<Announcements
	api={app}
	source={openInsights().announced}
	{deeds}
	profiles={site.profiles}
	editable={site.may('announcements', 'edit')}
/>
