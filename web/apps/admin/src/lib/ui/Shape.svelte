<script lang="ts" module>
	export { preview };

	const TURN_MS = 60_000;
</script>

<script lang="ts">
	import Self from './Shape.svelte';
	import { SHAPES, shapeOf } from './shapes.ts';

	interface Props {
		/** The name of the phone or computer it stands for. */
		of?: string;
		shape?: keyof typeof SHAPES;
	}

	/** Fills its box and turns once a minute. Its colour is `--shape`, and `--shape-ring` goes around it. */
	let { of = '', shape = shapeOf(of) }: Props = $props();

	/** By the page's clock, so that one is turned the same way wherever it shows up. */
	const since = performance.now() % TURN_MS;
</script>

<svg
	viewBox="-50 -50 100 100"
	aria-hidden="true"
	style:animation-duration="{TURN_MS}ms"
	style:animation-delay="-{since}ms"
>
	<path d={SHAPES[shape]} />
</svg>

{#snippet preview()}
	<div style="display: flex; flex-wrap: wrap; gap: 18px">
		{#each Object.keys(SHAPES) as (keyof typeof SHAPES)[] as name (name)}
			<div style="display: grid; justify-items: center; gap: 6px; font: var(--type-meta)">
				<div style="inline-size: 88px; block-size: 88px"><Self shape={name} /></div>
				<div style="inline-size: 32px; block-size: 32px"><Self shape={name} /></div>
				{name}
			</div>
		{/each}
	</div>
{/snippet}

<style>
	svg {
		display: block;
		inline-size: 100%;
		block-size: 100%;
		overflow: visible;
	}

	path {
		fill: var(--shape, var(--halo));
		stroke: var(--shape-ring, none);
		stroke-width: 4px;
		stroke-linejoin: round;
		paint-order: stroke;
		vector-effect: non-scaling-stroke;
		transition: fill 300ms;
	}

	@media (prefers-reduced-motion: no-preference) {
		svg {
			animation: turn linear infinite;
		}
	}

	@keyframes turn {
		to {
			rotate: 360deg;
		}
	}
</style>
