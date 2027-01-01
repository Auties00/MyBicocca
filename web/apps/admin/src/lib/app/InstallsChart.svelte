<script lang="ts" module>
	export { preview };

	const HEIGHT = 220;
	const [TOP, RIGHT, BOTTOM, LEFT] = [12, 74, 26, 34];
</script>

<script lang="ts">
	import { PLATFORMS, type Platform, type Usage } from '@mybicocca/lab-server/protocol';
	import Disclosure from '#lib/ui/Disclosure.svelte';
	import { dayOf } from '#lib/when.ts';
	import { demoInsights } from './demo.ts';
	import { lastDays } from './health.ts';
	import Self from './InstallsChart.svelte';
	import { PLATFORM_NAMES } from './words.ts';

	interface Props {
		days: Usage['days'];
		/** Only this platform. */
		only?: Platform | null;
	}

	/** How many installs were used on each of the last 30 days. */
	let { days, only = null }: Props = $props();

	const id = $props.id();
	let width = $state(800);
	let aimed = $state<number>();

	const shown = $derived(
		lastDays(30).map(
			(day) => days.find((d) => d.day === day) ?? { day, android: 0, ios: 0, web: 0 }
		)
	);
	/** A platform nobody uses yet would only be a line at the bottom. */
	const series = $derived(
		PLATFORMS.filter((p) => (only ? p === only : shown.some((d) => d[p] > 0)))
	);
	const most = $derived(Math.max(4, ...shown.flatMap((d) => series.map((p) => d[p]))));
	/** Steps of 1, 2 or 5 and their tens, so that there are three to five lines. */
	const step = $derived.by(() => {
		const tens = 10 ** Math.floor(Math.log10(most / 3));
		return [1, 2, 5, 10].map((n) => n * tens).find((s) => most / s <= 4.5)!;
	});
	const top = $derived(Math.ceil(most / step) * step);
	const x = $derived((i: number) => LEFT + (i * (width - LEFT - RIGHT)) / (shown.length - 1));
	const y = $derived((n: number) => TOP + (1 - n / top) * (HEIGHT - TOP - BOTTOM));
	const nameOf = (day: string) => dayOf(Date.parse(`${day}T12:00:00Z`));
	const short = (day: string) =>
		new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

	/** The names at the ends of the lines, moved apart where they would overlap. */
	const ends = $derived.by(() => {
		const last = shown.at(-1)!;
		const all = series.map((p) => ({ p, at: y(last[p]) })).sort((a, b) => b.at - a.at);
		for (const [i, end] of all.entries())
			end.at = Math.min(end.at, i > 0 ? all[i - 1].at - 16 : HEIGHT - BOTTOM);
		return all;
	});

	function aim(event: PointerEvent & { currentTarget: SVGSVGElement }) {
		const at = event.clientX - event.currentTarget.getBoundingClientRect().left;
		const i = Math.round(((at - LEFT) / (width - LEFT - RIGHT)) * (shown.length - 1));
		aimed = Math.min(shown.length - 1, Math.max(0, i));
	}
</script>

<div class="chart" bind:clientWidth={width}>
	<svg
		viewBox="0 0 {width} {HEIGHT}"
		height={HEIGHT}
		role="img"
		aria-label="Installs used per day in the last 30 days; the table below has the numbers"
		onpointermove={aim}
		onpointerdown={aim}
		onpointerleave={() => (aimed = undefined)}
	>
		{#each { length: Math.round(top / step) + 1 }, i (i)}
			<line class="grid" x1={LEFT} x2={width - RIGHT} y1={y(i * step)} y2={y(i * step)} />
			<text class="figures" x={LEFT - 8} y={y(i * step)} dy="4" text-anchor="end">
				{(i * step).toLocaleString('en-GB')}
			</text>
		{/each}
		{#each shown as { day }, i (day)}
			{#if (shown.length - 1 - i) % 7 === 0}
				<text x={x(i)} y={HEIGHT - 6} text-anchor="middle">
					{i === shown.length - 1 ? 'Today' : short(day)}
				</text>
			{/if}
		{/each}
		{#if aimed !== undefined}
			<line class="aim" x1={x(aimed)} x2={x(aimed)} y1={TOP} y2={HEIGHT - BOTTOM} />
		{/if}
		{#each series as p (p)}
			{@const line = shown.map((d, i) => `${x(i).toFixed(1)},${y(d[p]).toFixed(1)}`).join('L')}
			<linearGradient id="{id}-{p}" x2="0" y2="1">
				<stop class={p} stop-opacity="0.24" />
				<stop class={p} offset="1" stop-opacity="0" />
			</linearGradient>
			<path fill="url(#{id}-{p})" d="M{x(0)},{y(0)}L{line}V{y(0)}Z" />
			<path class={['line', p]} d="M{line}" />
			{#if aimed !== undefined}
				<circle class={p} cx={x(aimed)} cy={y(shown[aimed][p])} r="5" />
			{/if}
		{/each}
		{#each ends as { p, at } (p)}
			<circle class={p} cx={width - RIGHT + 9} cy={at} r="4" />
			<text class="end" x={width - RIGHT + 18} y={at} dy="4">{PLATFORM_NAMES[p]}</text>
		{/each}
	</svg>
	{#if aimed !== undefined}
		<div class={['tip', { left: aimed > shown.length / 2 }]} style:--x="{x(aimed)}px">
			<b>{nameOf(shown[aimed].day)}{aimed === shown.length - 1 ? ', so far' : ''}</b>
			{#each series as p (p)}
				<span><i class={p}></i>{PLATFORM_NAMES[p]}<b class="figures">{shown[aimed][p]}</b></span>
			{/each}
		</div>
	{/if}
</div>
<Disclosure title="The same as a table">
	<div class="scroll">
		<table class="figures">
			<thead>
				<tr>
					<th scope="col">Day</th>
					{#each series as p (p)}<th scope="col">{PLATFORM_NAMES[p]}</th>{/each}
				</tr>
			</thead>
			<tbody>
				{#each shown.toReversed() as d (d.day)}
					<tr>
						<th scope="row">{nameOf(d.day)}</th>
						{#each series as p (p)}<td>{d[p]}</td>{/each}
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
</Disclosure>

{#snippet preview()}
	{@const all = demoInsights().usage(null)}
	<div {@attach () => void all.look()}>
		{#if all.found}
			<Self days={all.found.days} />
			<Self days={all.found.days} only="web" />
		{/if}
	</div>
{/snippet}

<style>
	.chart {
		position: relative;
		--android: #40e3b1;
		--ios: #3d7efc;
		--web: #ca6719;
	}

	svg {
		display: block;
		inline-size: 100%;
		touch-action: pan-y;
	}

	text {
		fill: var(--text-muted);
		font: var(--type-meta);
	}

	.end {
		fill: var(--text);
	}

	.grid {
		stroke: var(--border);
	}

	.aim {
		stroke: var(--border-strong);
	}

	.line {
		fill: none;
		stroke-width: 3;
		stroke-linejoin: round;
		stroke-linecap: round;
	}

	circle {
		stroke: var(--surface);
		stroke-width: 2;
	}

	.line.android {
		stroke: var(--android);
	}

	.line.ios {
		stroke: var(--ios);
	}

	.line.web {
		stroke: var(--web);
	}

	circle.android {
		fill: var(--android);
	}

	circle.ios {
		fill: var(--ios);
	}

	circle.web {
		fill: var(--web);
	}

	stop.android {
		stop-color: var(--android);
	}

	stop.ios {
		stop-color: var(--ios);
	}

	stop.web {
		stop-color: var(--web);
	}

	i.android {
		background: var(--android);
	}

	i.ios {
		background: var(--ios);
	}

	i.web {
		background: var(--web);
	}

	.tip {
		position: absolute;
		inset-block-start: 8px;
		inset-inline-start: calc(var(--x) + 12px);
		display: grid;
		gap: 2px;
		min-inline-size: 148px;
		padding: 9px 12px;
		border-radius: var(--r-xs);
		background: var(--surface-raised);
		box-shadow: var(--elev-overlay);
		color: var(--text-muted);
		font: var(--type-meta);
		pointer-events: none;
	}

	.tip.left {
		translate: calc(-100% - 24px);
	}

	.tip b {
		color: var(--text);
		font: var(--type-ui-strong);
	}

	.tip span {
		display: flex;
		align-items: center;
		gap: 7px;
	}

	.tip span b {
		margin-inline-start: auto;
	}

	.tip i {
		inline-size: 9px;
		block-size: 9px;
		border-radius: 50%;
	}

	.scroll {
		max-block-size: 320px;
		overflow: auto;
	}

	table {
		inline-size: 100%;
		border-collapse: collapse;
		font: var(--type-ui);
	}

	th,
	td {
		padding: 5px 8px;
		border-block-end: 1px solid var(--border);
		text-align: end;
	}

	th:first-child {
		text-align: start;
	}

	thead th {
		position: sticky;
		inset-block-start: 0;
		background: var(--surface);
		color: var(--text-muted);
		font: var(--type-meta);
	}

	tbody th {
		font-weight: 400;
	}
</style>
