<script lang="ts" module>
	export { preview };

	const sample = $state({ bad: false });
</script>

<script lang="ts">
	import type { Component, Snippet } from 'svelte';
	import type { SvelteHTMLElements } from 'svelte/elements';
	import IconFine from '~icons/material-symbols/check';
	import IconHand from '~icons/material-symbols/back-hand-outline';
	import Self from './ShapeBadge.svelte';
	import { pathOf, type ShapeName } from './shapes.ts';

	interface Props {
		shape: ShapeName;
		size?: number;
		icon?: Component<SvelteHTMLElements['svg']>;
		/** Instead of an icon. */
		children?: Snippet;
	}

	/** An icon or a number on one of Material's shapes, which it can change, coloured by `--shape`, `--ring` and `--ink`. */
	let { shape, size = 40, icon: Icon, children }: Props = $props();
</script>

<span class="badge" style:--size="{size}px">
	<svg class="shape" viewBox="-50 -50 100 100" aria-hidden="true"><path d={pathOf(shape)} /></svg>
	{#if Icon}<Icon class="icon" aria-hidden="true" />{/if}
	{@render children?.()}
</span>

{#snippet preview()}
	<div style="display: flex; align-items: center; gap: 12px">
		<Self shape="cookie4" icon={IconHand} />
		<Self shape="puffyDiamond" icon={IconHand} />
		<div style="--shape: #15462b; --ring: var(--success); --ink: var(--success)">
			<Self shape="cookie9" icon={IconFine} size={52} />
		</div>
		<Self shape="sunny" size={28}>3</Self>
		<button onclick={() => (sample.bad = !sample.bad)} aria-label="Change the shape">
			<Self
				shape={sample.bad ? 'softBurst' : 'cookie9'}
				icon={sample.bad ? IconHand : IconFine}
				size={80}
			/>
		</button>
	</div>
{/snippet}

<style>
	.badge {
		display: inline-grid;
		flex: none;
		place-items: center;
		inline-size: var(--size);
		block-size: var(--size);
		color: var(--ink, var(--on-container));
		font: 700 0.75rem / 18px var(--font-ui);
	}

	.badge > :global(*) {
		grid-area: 1 / 1;
	}

	.shape {
		inline-size: 100%;
		block-size: 100%;
		overflow: visible;
	}

	path {
		fill: var(--shape, var(--container));
		stroke: var(--ring, none);
		stroke-width: 1.5px;
		stroke-linejoin: round;
		vector-effect: non-scaling-stroke;
		transition:
			d var(--spatial),
			fill var(--effects),
			stroke var(--effects);
	}

	.badge > :global(.icon) {
		z-index: 1;
		inline-size: var(--icon, 50%);
		block-size: var(--icon, 50%);
	}
</style>
