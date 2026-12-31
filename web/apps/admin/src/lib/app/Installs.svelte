<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Platform, Usage } from '@mybicocca/lab-server/protocol';
	import Bars from './Bars.svelte';
	import { demoInsights } from './demo.ts';
	import Found from './Found.svelte';
	import Self from './Installs.svelte';
	import InstallsChart from './InstallsChart.svelte';
	import type { Source } from './source.svelte.ts';
	import { PLATFORM_NAMES } from './words.ts';

	/** On how many phones and computers the apps are used, and which versions of them. */
	let { source, only }: { source: Source<Usage>; only: Platform | null } = $props();
</script>

<Found {source} from="usage">
	{#snippet children({ days, installs, versions })}
		<div class="sheet">
			<dl class="figures">
				{#each [['Last 24 hours', installs.day], ['Last 7 days', installs.week], ['Last 30 days', installs.month]] as const as [name, n] (name)}
					<div>
						<dt>{name}</dt>
						<dd>{n.toLocaleString('en-GB')}</dd>
					</div>
				{/each}
			</dl>
			<p>
				Installs that were used. One person can have several, and only those who share usage data
				count.
			</p>
			<InstallsChart {days} {only} />
		</div>
		{#if versions.length > 0}
			<section class="sheet" id="versions">
				<h2>Versions in use <span>in the last 7 days</span></h2>
				<Bars
					rows={versions.map((v) => ({
						name: v.app,
						note: only ? undefined : PLATFORM_NAMES[v.platform],
						value: v.installs
					}))}
				/>
			</section>
		{/if}
	{/snippet}
</Found>

{#snippet preview()}
	{@const all = demoInsights().usage(null)}
	<div style="display: grid; gap: 14px" {@attach () => void all.look()}>
		<Self source={all} only={null} />
	</div>
{/snippet}

<style>
	.sheet {
		min-inline-size: 0;
		padding: 16px 20px 18px;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1);
		scroll-margin-block-start: 24px;
	}

	h2 {
		margin-block-end: 10px;
		font: var(--type-title-s);
	}

	h2 > span {
		margin-inline-start: 4px;
		color: var(--text-muted);
		font-weight: 500;
	}

	dl {
		display: flex;
		flex-wrap: wrap;
		gap: 8px 44px;
	}

	dl > div {
		display: flex;
		flex-direction: column-reverse;
	}

	dt,
	p {
		color: var(--text-muted);
		font: var(--type-ui);
	}

	dd {
		font: var(--type-title-l);
	}

	p {
		color: var(--text-muted);
		font: var(--type-ui);
	}

	@media (max-width: 560px) {
		.sheet {
			padding-inline: 14px;
		}
	}
</style>
