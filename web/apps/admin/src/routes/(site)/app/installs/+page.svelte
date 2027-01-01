<script lang="ts">
	import type { Platform } from '@mybicocca/lab-server/protocol';
	import Icon from '~icons/material-symbols/smartphone-outline';
	import Detail from '#lib/app/Detail.svelte';
	import Installs from '#lib/app/Installs.svelte';
	import Platforms from '#lib/app/Platforms.svelte';
	import { openInsights } from '#lib/app/source.svelte.ts';

	const SPANS = { week: 'used in 7 days', day: 'in 24 hours', month: 'in 30 days' };
	let only = $state<Platform | null>(null);
	const source = $derived(openInsights().usage(only));
	const figures = $derived(
		source.found
			? [
					...(['week', 'day', 'month'] as const).map((span) => ({
						value: source.found!.installs[span].toLocaleString('en-GB'),
						text: SPANS[span]
					}))
				]
			: source.problem
				? []
				: null
	);
</script>

<Detail
	look="app"
	icon={Icon}
	shape="clover4"
	title="Installs"
	about="On how many phones and computers the apps are used, and which versions."
	{figures}
	sources={[source]}
>
	{#snippet filter()}<Platforms bind:only />{/snippet}
	<Installs {source} {only} />
</Detail>
