<script lang="ts" module>
	export { preview };

	const MOST_JOURNEYS = 3;
</script>

<script lang="ts">
	import type { Usage } from '@mybicocca/lab-server/protocol';
	import { demoInsights } from '#lib/app/demo.ts';
	import { usedPerDay } from '#lib/app/health.ts';
	import { byConcern } from '#lib/app/overview.ts';
	import type { Source } from '#lib/app/source.svelte.ts';
	import Trend from '#lib/app/Trend.svelte';
	import { count, journeyName } from '#lib/app/words.ts';
	import Worked from '#lib/app/Worked.svelte';
	import Self from './AppCard.svelte';
	import Rolling from '#lib/ui/Rolling.svelte';
	import Ghost from '#lib/ui/Ghost.svelte';
	import Card from '#lib/ui/Card.svelte';

	/** How many use the app, and how often it does what they want. */
	let { usage }: { usage: Source<Usage> } = $props();

	const perDay = $derived(usedPerDay(usage.found?.days ?? []));
</script>

<Card look="app" title="App" page="/(site)/app">
	{#if usage.found}
		{@const { installs, journeys } = usage.found}
		<div class="figures">
			<p class="week">
				<b><Rolling text={installs.week.toLocaleString('en-GB')} /></b>
				{installs.week === 1 ? 'install' : 'installs'} this week
			</p>
			<p>
				<b><Rolling text={installs.day.toLocaleString('en-GB')} /></b> in 24 hours,
				<b><Rolling text={installs.month.toLocaleString('en-GB')} /></b> in 30 days
			</p>
		</div>
		{#if perDay.some((used) => used > 0)}
			<div class="trend">
				<Trend
					values={perDay}
					label="Installs used per day in the last month"
					ends={[`${count(perDay.length, 'day')} ago`, 'yesterday']}
				/>
			</div>
		{/if}
		<div class="journeys">
			<h3><span>What people do</span><span>Worked, 7 days</span></h3>
			<ul role="list">
				{#each byConcern(journeys).slice(0, MOST_JOURNEYS) as j (j.name)}
					<li><span class="name">{journeyName(j.name)}</span><Worked journey={j} /></li>
				{:else}
					<li>Nobody did anything in the last 7 days.</li>
				{/each}
			</ul>
		</div>
	{:else if usage.unconnected}
		<p>Its usage data isn't connected yet.</p>
	{:else if usage.problem}
		<p>The installs can't be shown: {usage.problem}.</p>
	{:else}
		<Ghost label="Loading the installs" height={200} plain />
	{/if}
</Card>

{#snippet preview()}
	<div style="display: grid; grid-template-columns: repeat(auto-fill, 340px); gap: 16px">
		{#each [undefined, 'closed', 'broken'] as const as state (state)}
			{@const source = demoInsights(state).usage(null)}
			<div style="display: grid" {@attach () => void source.look()}><Self usage={source} /></div>
		{/each}
	</div>
{/snippet}

<style>
	.week > b {
		margin-inline-end: 4px;
		font: 700 2.25rem / 1.06 var(--font-ui);
		letter-spacing: -0.02em;
	}

	.week + p {
		margin-block-start: 4px;
	}

	.trend {
		--trend: 52px;
		display: grid;
		flex: 1;
	}

	.journeys {
		--change-order: -1;
		--meter: 52px;
		--meter-thick: 8px;
		--worked-gap: 8px;
		--worked-font: var(--type-meta);
		display: grid;
		gap: 8px;
		padding-block-start: 12px;
		border-block-start: 1px solid color-mix(in srgb, var(--text) 10%, transparent);
		container-type: inline-size;
	}

	h3,
	li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		font: var(--type-meta);
	}

	ul {
		display: grid;
		gap: 7px;
		color: var(--text);
	}

	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	@container (max-width: 265px) {
		li > :global(.worked > .meter) {
			display: none;
		}
	}
</style>
