<script lang="ts">
	import Permissions from '#lib/people/Permissions.svelte';
	import { getSite } from '#lib/people/site.svelte.ts';

	const site = $derived(getSite()());
</script>

<Permissions {site} />
