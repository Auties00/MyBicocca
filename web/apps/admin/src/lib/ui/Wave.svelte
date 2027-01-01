<script lang="ts" module>
	export { preview };

	const HEIGHT = 10;
	const THICK = 4;
	/** How long and how high one wave is. */
	const LONG = 32;
	const HIGH = 2.5;
	/** Between what is done and what is left. */
	const GAP = 6;
</script>

<script lang="ts">
	import Self from './Wave.svelte';

	interface Props {
		done: number;
		all: number;
		/** What it counts, for those who can't see it. */
		label: string;
	}

	/** Material's wavy progress: how many of something are done, while the rest still goes on. */
	let { done, all, label }: Props = $props();

	const id = $props.id();
	let width = $state(240);

	const end = $derived(all > 0 ? THICK / 2 + Math.min(1, done / all) * (width - THICK) : THICK / 2);
	const wave = $derived.by(() => {
		const half = LONG / 2;
		const many = Math.ceil(width / half) + 3;
		// Curves between the tops and bottoms; the handles make them look like a sine.
		const curves = Array.from({ length: many }, (_, i) => {
			const high = i % 2 ? HIGH : -HIGH;
			return `c${half * 0.3642},${high} ${half * 0.6358},${high} ${half},0`;
		});
		return `M${-LONG},${HEIGHT / 2}${curves.join('')}`;
	});
</script>

<div
	bind:clientWidth={width}
	role="progressbar"
	aria-label={label}
	aria-valuemin={0}
	aria-valuemax={all}
	aria-valuenow={done}
>
	<svg viewBox="0 0 {width} {HEIGHT}" aria-hidden="true">
		<clipPath {id}><rect x="0" y="0" width={Math.max(0, end)} height={HEIGHT} rx="2" /></clipPath>
		{#if done > 0}<g clip-path="url(#{id})"><path class="wave" d={wave} /></g>{/if}
		{#if end + GAP < width - THICK}
			<line x1={end + GAP} x2={width - THICK / 2} y1={HEIGHT / 2} y2={HEIGHT / 2} />
			<circle cx={width - THICK / 2} cy={HEIGHT / 2} r={THICK / 2} />
		{/if}
	</svg>
</div>

{#snippet preview()}
	<div style="display: grid; gap: 16px; inline-size: 300px">
		{#each [0, 1, 3, 4] as n (n)}<Self done={n} all={4} label="Checks" />{/each}
	</div>
{/snippet}

<style>
	div {
		min-inline-size: 0;
	}

	svg {
		display: block;
		inline-size: 100%;
		block-size: 10px;
	}

	.wave,
	line {
		fill: none;
		stroke-width: 4px;
		stroke-linecap: round;
	}

	.wave {
		stroke: var(--wave, var(--accent));
		animation: go 1.4s linear infinite;
	}

	line {
		stroke: var(--container);
	}

	circle {
		fill: var(--wave, var(--accent));
	}

	@keyframes go {
		to {
			translate: 32px 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.wave {
			animation: none;
		}
	}
</style>
