<script lang="ts" module>
	export { preview };

	/** With fewer, a share says little. */
	const ENOUGH = 20;
	/** In points of a hundred; less is chance. */
	const NOTABLE = 3;
</script>

<script lang="ts">
	import { PLATFORMS, type Platform, type Tried, type Usage } from '@mybicocca/lab-server/protocol';
	import Button from '#lib/ui/Button.svelte';
	import { tooltip } from '#lib/ui/tooltip.svelte.ts';
	import { demoInsights } from './demo.ts';
	import Found from './Found.svelte';
	import InstallsChart from './InstallsChart.svelte';
	import { watching, type Insights } from './source.svelte.ts';
	import Self from './UsageView.svelte';
	import {
		duration,
		journeyName,
		outcomeText,
		percent,
		PLATFORM_NAMES,
		screenName
	} from './words.ts';

	interface Props {
		usage: Insights['usage'];
		/** Shared, so that asking again asks for what is shown. */
		only?: Platform | null;
	}

	/** Who uses the apps, for what, and how well that goes. */
	let { usage, only = $bindable(null) }: Props = $props();

	const source = $derived(usage(only));
	$effect(() => watching(source));

	/** What someone cancelled neither worked nor failed. */
	const tried = (t: Tried) => t.times - t.cancelled;
	const failed = (t: Tried) => tried(t) - t.ok;

	function change({ before, ...now }: Usage['journeys'][number]): number {
		if (!before || tried(before) < ENOUGH || tried(now) < ENOUGH) return 0;
		const points = 100 * (now.ok / tried(now) - before.ok / tried(before));
		return Math.abs(points) < NOTABLE ? 0 : points;
	}
</script>

{#snippet bars(rows: { name: string; note?: string; value: number }[])}
	{@const most = Math.max(...rows.map((r) => r.value))}
	<ul role="list" class="bars">
		{#each rows as { name, note, value }, i (i)}
			<li>
				<span class="label"
					>{name}{#if note}<span>{note}</span>{/if}</span
				>
				<b class="figures">{value.toLocaleString('en-GB')}</b>
				<i style:inline-size="{(100 * value) / most}%"></i>
			</li>
		{/each}
	</ul>
{/snippet}

<div class="platforms" role="group" aria-label="Platform">
	{#each [null, ...PLATFORMS] as p (p)}
		<Button variant="quiet" pressed={only === p} onclick={() => (only = p)}>
			{p ? PLATFORM_NAMES[p] : 'All'}
		</Button>
	{/each}
</div>

<Found {source} from="usage">
	{#snippet children({ days, installs, versions, journeys, screens }: Usage)}
		<div class="sheet installs">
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

		{#if journeys.length > 0}
			<div class="sheet">
				<h3>What people did in the last 7 days</h3>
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
							{#each journeys as j (j.name)}
								{@const points = change(j)}
								<tr>
									<th scope="row">{journeyName(j.name)}</th>
									<td class="figures">{j.times.toLocaleString('en-GB')}</td>
									<td class="figures"
										><div class="worked">
											<span class="meter" aria-hidden="true">
												<i style:inline-size="{tried(j) ? (100 * j.ok) / tried(j) : 0}%"></i>
											</span>
											<span>{percent(j.ok, tried(j))}</span>
											{#if points !== 0}
												<span
													class={points < 0 ? 'worse' : 'better'}
													{@attach tooltip(() => ({
														text: `${percent(j.before!.ok, tried(j.before!))} worked in the 7 days before`
													}))}
												>
													{points < 0 ? '▼' : '▲'}
													{Math.abs(points).toFixed(0)}
													<span class="sr-only">points {points < 0 ? 'worse' : 'better'}</span>
												</span>
											{/if}
										</div></td
									>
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
		{/if}

		<div class="pair">
			{#if screens.length > 0}
				<div class="sheet">
					<h3>Most opened screens</h3>
					{@render bars(screens.map((s) => ({ name: screenName(s.screen), value: s.opened })))}
				</div>
			{/if}
			{#if versions.length > 0}
				<div class="sheet">
					<h3>Versions in use</h3>
					{@render bars(
						versions.map((v) => ({
							name: v.app,
							note: only ? undefined : PLATFORM_NAMES[v.platform],
							value: v.installs
						}))
					)}
				</div>
			{/if}
		</div>
	{/snippet}
</Found>

{#snippet preview()}
	<div style="display: grid; gap: 14px"><Self usage={demoInsights().usage} /></div>
{/snippet}

<style>
	.platforms {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}

	.sheet {
		min-inline-size: 0;
		padding: 16px 20px 18px;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1);
	}

	h3 {
		margin-block-end: 10px;
		font: var(--type-title-s);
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
		margin-block: 6px 16px;
		text-wrap: pretty;
	}

	.scroll {
		margin-inline: -8px;
		overflow-x: auto;
	}

	table {
		inline-size: 100%;
		border-collapse: collapse;
		font: var(--type-ui);
	}

	th,
	td {
		padding: 8px;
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

	td {
		color: var(--text-muted);
	}

	td.figures {
		color: var(--text);
	}

	.worked {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.meter {
		inline-size: 72px;
		block-size: 6px;
		border-radius: 3px;
		background: var(--track);
		overflow: clip;
	}

	.meter > i {
		display: block;
		block-size: 100%;
		background: var(--container);
	}

	.worse {
		color: var(--danger);
	}

	.better {
		color: var(--success);
	}

	.pair {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(340px, 100%), 1fr));
		align-items: start;
		gap: 14px;
	}

	.bars {
		display: grid;
		gap: 9px;
	}

	.bars li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: 3px 12px;
		font: var(--type-ui);
	}

	.label > span {
		margin-inline-start: 8px;
		color: var(--text-muted);
	}

	.bars b {
		font: var(--type-ui-strong);
	}

	.bars i {
		grid-column: 1 / -1;
		block-size: 6px;
		border-start-end-radius: 3px;
		border-end-end-radius: 3px;
		background: var(--container);
	}

	@media (max-width: 560px) {
		.sheet {
			padding-inline: 14px;
		}
	}
</style>
