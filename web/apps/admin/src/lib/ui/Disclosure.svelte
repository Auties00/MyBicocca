<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import IconDown from '~icons/material-symbols/keyboard-arrow-down';
	import Self from './Disclosure.svelte';
	import Fold from './Fold.svelte';

	interface Props {
		title: string;
		children: Snippet;
	}

	/** A heading that opens what belongs to it. */
	let { title, children }: Props = $props();

	const id = $props.id();
	let open = $state(false);
</script>

<div>
	<h3>
		<button type="button" aria-expanded={open} aria-controls={id} onclick={() => (open = !open)}>
			{title}
			<IconDown aria-hidden="true" />
		</button>
	</h3>
	<Fold {open} {id}>{@render children()}</Fold>
</div>

{#snippet preview()}
	<div style="inline-size: 320px">
		<Self title="History"><p>Nothing has changed so far.</p></Self>
	</div>
{/snippet}

<style>
	h3 {
		font: var(--type-title-s);
	}

	button {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		inline-size: 100%;
		min-block-size: 36px;
		border-radius: var(--r-xs);
		font: inherit;
		text-align: start;
	}

	button > :global(svg) {
		flex: none;
		inline-size: 20px;
		block-size: 20px;
		transition: rotate 260ms var(--ease-out);
	}

	button[aria-expanded='true'] > :global(svg) {
		rotate: 180deg;
	}

	@media (prefers-reduced-motion: reduce) {
		button > :global(svg) {
			transition: none;
		}
	}
</style>
