<script lang="ts">
	import type { Platform } from '@mybicocca/lab-server/protocol';
	import Actions from '#lib/app/Actions.svelte';
	import Detail from '#lib/app/Detail.svelte';
	import Platforms from '#lib/app/Platforms.svelte';
	import { openInsights } from '#lib/app/source.svelte.ts';

	let only = $state<Platform | null>(null);
	const source = $derived(openInsights().usage(only));
</script>

<Detail
	title="What people do"
	about="How often each action worked in the last 7 days. What got worse comes first."
	sources={[source]}
>
	<Platforms bind:only />
	<Actions {source} />
</Detail>
