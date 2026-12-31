<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import { demoInsights } from './demo.ts';
	import Found from './Found.svelte';
	import { byHealth } from './health.ts';
	import Self from './Services.svelte';
	import ServiceRow from './ServiceRow.svelte';
	import type { Insights } from './source.svelte.ts';

	/** How the services behind the app answer it, as the apps themselves met it. */
	let { source }: { source: Insights['services'] } = $props();
</script>

<Found {source} from="usage">
	{#snippet children(reports)}
		{#if reports.length > 0}
			<ul role="list">
				{#each byHealth(reports) as { report, state } (report.service)}
					<ServiceRow {report} {state} />
				{/each}
			</ul>
		{:else}
			<p>No app has sent a request in the last 30 days, or none has sent usage data yet.</p>
		{/if}
	{/snippet}
</Found>

{#snippet preview()}
	{#each [undefined, 'calm', 'empty', 'closed', 'broken'] as const as how (how)}
		{@const { services } = demoInsights(how)}
		<div {@attach () => void services.look()}><Self source={services} /></div>
	{/each}
{/snippet}

<style>
	ul {
		padding: 6px;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1);
	}

	ul > :global(li + li) {
		border-block-start: 1px solid var(--border);
	}

	p {
		padding: 28px 20px;
		border-radius: var(--r-lg);
		background: var(--surface);
		color: var(--text-muted);
		font: var(--type-ui);
		text-align: center;
	}
</style>
