<script lang="ts">
	import { openInsights } from '#lib/app/source.svelte.ts';
	import Home from '#lib/home/Home.svelte';
	import { getSite } from '#lib/people/site.svelte.ts';
	import { openPulls } from '#lib/pulls/pulls.svelte.ts';

	const site = $derived(getSite()());
</script>

<Home {site} pulls={openPulls()} insights={openInsights()} />
