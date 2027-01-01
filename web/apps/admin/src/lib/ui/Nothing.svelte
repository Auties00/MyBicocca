<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import Self from './Nothing.svelte';
	import Shape from './Shape.svelte';
	import type { ShapeName } from './shapes.ts';

	interface Props {
		title: string;
		shape: ShapeName;
		/** When there will be something, in a sentence or two. */
		children: Snippet;
	}

	/** Instead of a list that is still empty. */
	let { title, shape, children }: Props = $props();
</script>

<div class="nothing">
	<div class="behind"><Shape {shape} turns /></div>
	<div class="words">
		<h3>{title}</h3>
		<p>{@render children()}</p>
	</div>
</div>

{#snippet preview()}
	<div style="margin-inline: -24px; padding: 24px; background: var(--bg)">
		<Self title="No recordings yet" shape="clover8">
			A paired phone uploads the walks it records by itself, once it is on Wi-Fi. They then wait
			here to be downloaded.
		</Self>
	</div>
{/snippet}

<style>
	.nothing {
		--shape: var(--surface);
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-items: center;
		padding-block: 16px;
	}

	.nothing > * {
		grid-area: 1 / 1;
	}

	/* The corners of what turns would make the page larger again and again. */
	.behind {
		inline-size: min(400px, 92%);
		aspect-ratio: 1;
		margin: auto;
		overflow: clip;
	}

	.words {
		z-index: 1;
		display: grid;
		gap: 8px;
		inline-size: min(264px, 76%);
		margin: auto;
		text-align: center;
		text-wrap: balance;
	}

	h3 {
		color: var(--text);
		font: var(--type-title-s);
	}

	p {
		color: var(--text-muted);
		font: var(--type-ui);
	}
</style>
