<script lang="ts" module>
	export { preview };

	/** Around the line, so that its end isn't cut. */
	const EDGE = 5;
</script>

<script lang="ts">
	import Self from './Trend.svelte';

	interface Props {
		values: readonly number[];
		/** What it shows, for those who can't see it. */
		label: string;
		/** What stands below its two ends. */
		ends: readonly [string, string];
	}

	/** Only whether something goes up or down; as large as the room it gets. */
	let { values, label, ends }: Props = $props();

	const id = $props.id();
	let width = $state(300);
	let height = $state(90);

	const most = $derived(Math.max(1, ...values));
	const points = $derived(
		values.map((v, i) => [
			EDGE + (i * (width - 2 * EDGE)) / Math.max(1, values.length - 1),
			EDGE + (1 - v / most) * (height - 2 * EDGE)
		])
	);
	const line = $derived(points.map((p) => p.map((n) => n.toFixed(1)).join()).join('L'));
</script>

<figure>
	<div bind:clientWidth={width} bind:clientHeight={height}>
		<svg viewBox="0 0 {width} {height}" role="img" aria-label={label}>
			<linearGradient {id} x2="0" y2="1">
				<stop class="top" />
				<stop class="bottom" offset="1" />
			</linearGradient>
			<path fill="url(#{id})" d="M{EDGE},{height}L{line}V{height}Z" />
			<path class="line" d="M{line}" />
			{#if points.length > 0}
				<circle cx={points.at(-1)![0]} cy={points.at(-1)![1]} r="4" />
			{/if}
		</svg>
	</div>
	<figcaption aria-hidden="true"><span>{ends[0]}</span><span>{ends[1]}</span></figcaption>
</figure>

{#snippet preview()}
	<div style="display: grid; inline-size: 420px; block-size: 160px">
		<Self
			values={[4, 9, 7, 12, 18, 15, 22, 21, 30]}
			label="Going up"
			ends={['9 days ago', 'yesterday']}
		/>
	</div>
{/snippet}

<style>
	figure {
		display: grid;
		grid-template-rows: minmax(0, 1fr) auto;
		min-block-size: 0;
	}

	div {
		position: relative;
		min-block-size: var(--trend, 80px);
	}

	svg {
		position: absolute;
		inset: 0;
	}

	stop {
		stop-color: var(--accent);
	}

	.top {
		stop-opacity: 0.34;
	}

	.bottom {
		stop-opacity: 0;
	}

	.line {
		fill: none;
		stroke: var(--accent);
		stroke-width: 2.5;
		stroke-linejoin: round;
		stroke-linecap: round;
	}

	circle {
		fill: var(--on-container);
		stroke: var(--accent);
		stroke-width: 2;
	}

	figcaption {
		display: flex;
		justify-content: space-between;
		margin-block-start: 6px;
		color: var(--text-muted);
		font: var(--type-meta);
	}
</style>
