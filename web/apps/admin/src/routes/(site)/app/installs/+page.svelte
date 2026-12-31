<script lang="ts">
	import type { Platform } from '@mybicocca/lab-server/protocol';
	import Detail from '#lib/app/Detail.svelte';
	import Installs from '#lib/app/Installs.svelte';
	import Platforms from '#lib/app/Platforms.svelte';
	import { openInsights } from '#lib/app/source.svelte.ts';

	let only = $state<Platform | null>(null);
	const source = $derived(openInsights().usage(only));
</script>

<Detail
	title="Installs"
	about="On how many phones and computers the apps are used, and which versions."
	sources={[source]}
>
	<Platforms bind:only />
	<Installs {source} {only} />
</Detail>
