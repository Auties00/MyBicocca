<script lang="ts">
	import App from '#lib/app/App.svelte';
	import { openInsights } from '#lib/app/source.svelte.ts';
	import { getSite } from '#lib/people/site.svelte.ts';

	const site = $derived(getSite()());
	const sees = $derived({
		insights: site.may('insights', 'view'),
		announcements: site.may('announcements', 'view')
	});
</script>

<App insights={openInsights()} {sees} />
