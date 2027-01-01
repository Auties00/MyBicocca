<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Usage } from '@mybicocca/lab-server/protocol';
	import Self from './Actions.svelte';
	import Bars from './Bars.svelte';
	import { demoInsights } from './demo.ts';
	import Found from './Found.svelte';
	import { byConcern, change, failed } from './overview.ts';
	import type { Source } from './source.svelte.ts';
	import { duration, journeyName, outcomeText, screenName } from './words.ts';
	import Worked from './Worked.svelte';

	/** What people do in the apps, and how well that goes. */
	let { source }: { source: Source<Usage> } = $props();
</script>

<Found {source} from="usage">
	{#snippet children({ journeys, screens })}
		{#if journeys.length > 0}
			<div class="sheet">
				<div class="scroll">
					<table>
						<thead>
							<tr>
								<th scope="col">Action</th>
								<th scope="col">Times</th>
								<th scope="col">Worked</th>
								<th scope="col">Mostly failed because it</th>
								<th scope="col">Usual time</th>
								<th scope="col">Slow quarter</th>
							</tr>
						</thead>
						<tbody>
							{#each byConcern(journeys) as j (j.name)}
								<tr class={{ worse: change(j) < 0 }}>
									<th scope="row">{journeyName(j.name)}</th>
									<td class="figures">{j.times.toLocaleString('en-GB')}</td>
									<td><Worked journey={j} /></td>
									<td>{failed(j) > 0 && j.fault ? outcomeText(j.fault) : ''}</td>
									<td class="figures">{j.medianMs === null ? '–' : duration(j.medianMs)}</td>
									<td class="figures">
										{j.slowMs === null ? '–' : `over ${duration(j.slowMs)}`}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			</div>
		{:else}
			<p>Nobody did anything in the last 7 days, or no app has sent usage data yet.</p>
		{/if}
		{#if screens.length > 0}
			<section class="sheet" id="screens">
				<h2>Most opened screens <span>in the last 7 days</span></h2>
				<Bars rows={screens.map((s) => ({ name: screenName(s.screen), value: s.opened }))} />
			</section>
		{/if}
	{/snippet}
</Found>

{#snippet preview()}
	{@const all = demoInsights().usage(null)}
	<div style="display: grid; gap: 14px" {@attach () => void all.look()}><Self source={all} /></div>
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

	p {
		padding: 28px 20px;
		border-radius: var(--r-lg);
		background: var(--surface);
		color: var(--text-muted);
		font: var(--type-ui);
		text-align: center;
	}

	.scroll {
		margin-inline: -8px;
		overflow-x: auto;
	}

	table {
		inline-size: 100%;
		border-collapse: separate;
		border-spacing: 0;
		font: var(--type-ui);
	}

	th,
	td {
		padding: 9px 12px;
		border-block-start: 1px solid var(--border);
		text-align: start;
		white-space: nowrap;
	}

	thead th {
		border: 0;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	tbody th {
		font: var(--type-ui-strong);
	}

	td.figures {
		color: var(--text);
	}

	.worse > * {
		border-color: transparent;
		background: color-mix(in srgb, var(--danger-container) 62%, transparent);
	}

	.worse > :first-child {
		border-start-start-radius: 12px;
		border-end-start-radius: 12px;
	}

	.worse > :last-child {
		border-start-end-radius: 12px;
		border-end-end-radius: 12px;
	}

	.worse + .worse > * {
		box-shadow: inset 0 3px var(--surface);
	}

	.worse + tr:not(.worse) > * {
		border-color: transparent;
	}

	@media (max-width: 560px) {
		.sheet {
			padding-inline: 14px;
		}
	}
</style>
