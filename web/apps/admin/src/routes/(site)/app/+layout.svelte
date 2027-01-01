<script lang="ts">
	import type { Area } from '@mybicocca/lab-server/protocol';
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { getSite } from '#lib/people/site.svelte.ts';

	let { children }: { children: Snippet } = $props();

	const site = $derived(getSite()());

	/** The areas that open a page, any of them, where it isn't only how the app does. */
	const OPENED_BY: Record<string, Area[]> = {
		'/(site)/app': ['insights', 'announcements'],
		'/(site)/app/announcements': ['announcements']
	};
	const areas = $derived(OPENED_BY[page.route.id ?? ''] ?? ['insights']);
</script>

{#if areas.some((area) => site.may(area, 'view'))}
	{@render children()}
{:else}
	<p>
		Your tags don't let you see
		{areas.includes('insights') ? 'how the app does' : 'the announcements'}.
	</p>
{/if}

<style>
	p {
		padding: 40px 20px;
		color: var(--text-muted);
		font: var(--type-ui);
		text-align: center;
	}
</style>
