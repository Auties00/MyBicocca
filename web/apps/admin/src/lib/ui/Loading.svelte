<script lang="ts" module>
	export { preview };

	/** Google's own takes seven too. */
	const TURNS: ShapeName[] = [
		'softBurst',
		'cookie9',
		'pentagon',
		'sunny',
		'cookie4',
		'cookie6',
		'clover4'
	];
	const EACH_MS = 650;
</script>

<script lang="ts">
	import Self from './Loading.svelte';
	import { polygonOf, type ShapeName } from './shapes.ts';
	import { spring } from './spring.ts';

	/** For a wait of a few seconds: a shape that keeps turning into the next. It doesn't show at once. */
	let { size = 48 }: { size?: number } = $props();

	function morph(node: HTMLElement) {
		if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		const { easing } = spring(0.6, 200);
		const running = node.animate(
			[...TURNS, TURNS[0]].map((name) => ({ clipPath: polygonOf(name), easing })),
			{ duration: EACH_MS * TURNS.length, iterations: Infinity }
		);
		return () => running.cancel();
	}
</script>

<span class="loading" style:--size="{size}px" aria-hidden="true">
	<span style:clip-path={polygonOf(TURNS[0])} {@attach morph}></span>
</span>

{#snippet preview()}
	<div style="display: flex; align-items: center; gap: 24px">
		{#each [20, 32, 48, 96] as px (px)}<Self size={px} />{/each}
	</div>
{/snippet}

<style>
	.loading {
		display: inline-grid;
		flex: none;
		inline-size: var(--size);
		block-size: var(--size);
		/* Something that is there within a moment doesn't flash. */
		animation: appear 150ms 200ms both;
	}

	.loading > span {
		background: var(--loading, var(--accent-text));
	}

	@keyframes appear {
		from {
			opacity: 0;
		}
	}

	@keyframes turn {
		to {
			rotate: 360deg;
		}
	}

	@keyframes breathe {
		to {
			opacity: 0.45;
		}
	}

	@media (prefers-reduced-motion: no-preference) {
		.loading > span {
			animation: turn 4.7s linear infinite;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.loading > span {
			animation: breathe 1.2s ease-in-out infinite alternate;
		}
	}
</style>
