<script lang="ts">
	import type { Platform } from '@mybicocca/lab-server/protocol';
	import Icon from '~icons/material-symbols/touch-app-outline';
	import Actions from '#lib/app/Actions.svelte';
	import Detail from '#lib/app/Detail.svelte';
	import { actionsInFigures } from '#lib/app/overview.ts';
	import Platforms from '#lib/app/Platforms.svelte';
	import { openInsights } from '#lib/app/source.svelte.ts';

	let only = $state<Platform | null>(null);
	const source = $derived(openInsights().usage(only));
	const figures = $derived(
		source.found ? actionsInFigures(source.found.journeys) : source.problem ? [] : null
	);
</script>

<Detail
	look="actions"
	icon={Icon}
	shape="cookie6"
	title="What people do"
	about="How often each action worked in the last 7 days. What got worse comes first."
	{figures}
	sources={[source]}
>
	{#snippet filter()}<Platforms bind:only />{/snippet}
	<Actions {source} />
</Detail>
