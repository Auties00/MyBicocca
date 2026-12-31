<script lang="ts">
	import People from '#lib/people/People.svelte';
	import { getSite } from '#lib/people/site.svelte.ts';

	const site = $derived(getSite()());
</script>

<People {site} />
