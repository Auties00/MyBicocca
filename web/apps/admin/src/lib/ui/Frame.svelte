<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { SvelteHTMLElements } from 'svelte/elements';
	import { SHAPES } from '#lib/ui/shapes.ts';
	import Self from './Frame.svelte';
	import { LOOKS, type LookName } from './looks.ts';

	interface Props extends Omit<SvelteHTMLElements['section'], 'class' | 'style'> {
		look: LookName;
		/** It has a link with the class `whole`, which a click anywhere on the card opens. */
		opens?: boolean;
		children: Snippet;
	}

	/** A card of the home page with its tint and the large shapes behind. What is in it goes below each other. */
	let { look, opens = false, children, ...rest }: Props = $props();

	const { ground, edge, behind } = $derived(LOOKS[look]);
</script>

<section {...rest} class={['frame', look, { opens }]} style:--ground={ground} style:--edge={edge}>
	{#each behind as { shape, size, inset, turn, strength, tint } (shape)}
		<svg
			viewBox="-50 -50 100 100"
			aria-hidden="true"
			style:inset
			style:inline-size="{size}px"
			style:block-size="{size}px"
			style:rotate="{turn}deg"
			style:opacity={strength}
			style:fill={tint}
		>
			<path d={SHAPES[shape]} />
		</svg>
	{/each}
	{@render children()}
</section>

{#snippet preview()}
	<div style="display: grid; grid-template-columns: repeat(auto-fill, 280px); gap: 16px">
		{#each Object.keys(LOOKS) as LookName[] as name (name)}
			<Self look={name}
				><b>{name}</b>
				<p style="min-block-size: 120px">Something in it.</p></Self
			>
		{/each}
	</div>
{/snippet}

<style>
	.frame {
		position: relative;
		/* So that the shapes stay behind everything in here, but not behind the card. */
		isolation: isolate;
		display: flex;
		flex-direction: column;
		gap: 14px;
		min-inline-size: 0;
		padding: 20px;
		overflow: clip;
		border: 1px solid var(--edge);
		border-radius: 26px;
		background: var(--ground);
		box-shadow: 0 10px 28px -14px #000000d6;
		color: var(--text-muted);
		font: var(--type-meta);
		transition: border-color 170ms;
	}

	svg {
		position: absolute;
		z-index: -1;
		pointer-events: none;
	}

	.frame :global(b) {
		color: var(--text);
		font-weight: 500;
	}

	.frame :global(.whole) {
		color: var(--text);
		text-decoration: none;
	}

	.frame :global(.whole::after) {
		content: '';
		position: absolute;
		inset: 0;
		/* Above the charts; what opens something else has a 2. */
		z-index: 1;
		border-radius: 25px;
	}

	.frame :global(.whole:focus-visible) {
		outline: none;
	}

	.frame:has(:global(.whole:focus-visible)) {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}

	/* A light over all of it, which costs less to draw than a filter. */
	.opens::before {
		content: '';
		position: absolute;
		inset: 0;
		z-index: -1;
		background: var(--on-container);
		opacity: 0;
		transition: opacity 170ms;
	}

	@media (hover: hover) {
		.opens:hover {
			border-color: color-mix(in srgb, var(--edge), var(--on-container) 8%);
		}

		.opens:hover::before {
			opacity: 0.028;
		}
	}

	.opens:active::before {
		opacity: 0.05;
	}

	@media (max-width: 760px) {
		.frame {
			padding: 16px;
		}
	}
</style>
