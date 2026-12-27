<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import Self from './BeaconFigure.svelte';
	import { haloOf, haloPath, haloShare, TWELVE } from './halo.ts';
	import { beaconModel, type Print } from './model.svelte.ts';

	interface Props {
		/** The beacon's item id, which decides its halo. */
		id: string;
		print: Print;
		/** Of the square it is in, in CSS pixels. */
		size: number;
		/** The largest `size` gets while this is shown, so its canvas stays the same. */
		room?: number;
		/** From 0, upright as in lists, to 1, three quarters turned as in the details. */
		turn?: number;
		/** Degrees the halo is turned by. */
		spin?: number;
		/** Drawn in crimson. */
		chosen?: boolean;
		/** Not up on a wall and working. */
		off?: boolean;
		/** Changed here, but not saved yet. */
		waiting?: boolean;
		/** Others were heard since: the halo breathes. */
		quiet?: boolean;
	}

	let {
		id,
		print,
		size,
		room = size,
		turn = 0,
		spin = 0,
		chosen = false,
		off = false,
		waiting = false,
		quiet = false
	}: Props = $props();

	let canvas = $state<HTMLCanvasElement>();

	const path = $derived(turn >= 1 ? haloPath(TWELVE, 50) : haloPath(haloOf(id), 50, turn));

	beaconModel.load();

	$effect(() => {
		void beaconModel.version;
		const ctx = canvas?.getContext('2d');
		if (!ctx || beaconModel.kind === 'loading') return;
		const scale = devicePixelRatio;
		const all = Math.round(room * scale);
		if (ctx.canvas.width !== all) ctx.canvas.width = ctx.canvas.height = all;
		else ctx.clearRect(0, 0, all, all);
		const px = Math.min(Math.round(size * scale), all);
		const at = (all - px) / 2;
		beaconModel.draw(ctx, Math.round(at), Math.round(at), px, turn, print, scale);
	});
</script>

<span
	class={['figure', { chosen, off, waiting, quiet }]}
	style:--size="{size}px"
	style:--room="{room}px"
	aria-hidden="true"
>
	<svg viewBox="-50 -50 100 100" style:scale={haloShare(turn)} style:rotate="{spin}deg">
		<path d={path} />
	</svg>
	<canvas bind:this={canvas}></canvas>
</span>

{#snippet preview()}
	{@const words = { name: 'B12', below: 'Demo - Floor 1' }}
	{#each ['light', 'dark'] as theme (theme)}
		<div
			class="lab-theme"
			style:color-scheme={theme}
			style="display: flex; flex-wrap: wrap; align-items: center; gap: 20px; padding: 20px; background: var(--surface)"
		>
			<Self id="b1" print={words} size={40} />
			<Self id="b2" print={words} size={40} />
			<Self id="b1" print={words} size={64} />
			<Self id="b2" print={words} size={96} />
			<Self id="b1" print={words} size={96} chosen />
			<Self id="b1" print={words} size={96} off />
			<Self id="b1" print={words} size={96} waiting />
			<Self id="b1" print={words} size={96} quiet />
			<Self id="b1" print={words} size={160} turn={1} chosen />
			<Self id="b1" print={words} size={160} turn={0.5} chosen />
		</div>
	{/each}
{/snippet}

<style>
	.figure {
		position: relative;
		display: inline-block;
		flex: none;
		inline-size: var(--size);
		block-size: var(--size);
	}

	svg {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		overflow: visible;
	}

	path {
		fill: var(--halo);
		stroke: var(--halo-line);
		stroke-width: 1px;
		vector-effect: non-scaling-stroke;
		transition:
			fill 300ms,
			stroke 300ms;
	}

	/* Its size stays while the beacon grows and shrinks inside. */
	canvas {
		position: absolute;
		inset: calc((var(--size) - var(--room)) / 2);
		inline-size: var(--room);
		block-size: var(--room);
		max-inline-size: none;
		filter: drop-shadow(0 1px 1.5px var(--case-shadow));
		transition: opacity 300ms;
	}

	.off path {
		fill: var(--halo-off);
		stroke: var(--halo-off-line);
		stroke-dasharray: 3 3;
	}

	.off canvas {
		opacity: 0.76;
	}

	.chosen path {
		fill: var(--accent);
		stroke: var(--accent);
	}

	.waiting path {
		stroke: var(--text);
		stroke-width: 1.5px;
		stroke-dasharray: 5 4;
	}

	.quiet path {
		--rest: var(--halo);
		fill: color-mix(in oklab, var(--rest), var(--halo-off) 50%);
	}

	.quiet.chosen path {
		--rest: var(--accent);
	}

	@media (prefers-reduced-motion: no-preference) {
		.quiet path {
			animation: breathe 1.4s cubic-bezier(0.4, 0, 0.2, 1) infinite alternate;
		}
	}

	@keyframes breathe {
		from {
			fill: var(--rest);
		}
		to {
			fill: color-mix(in oklab, var(--rest), var(--halo-off) 85%);
		}
	}
</style>
