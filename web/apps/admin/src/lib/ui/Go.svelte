<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import IconGo from '~icons/material-symbols/arrow-forward';
	import Self from './Go.svelte';
</script>

<!-- @component Shows that a card opens something; the link itself is the card's title. -->
<span aria-hidden="true"><IconGo /></span>

{#snippet preview()}
	<Self />
{/snippet}

<style>
	span {
		display: grid;
		flex: none;
		place-items: center;
		inline-size: 32px;
		block-size: 32px;
		border-radius: 11px;
		background: color-mix(in srgb, var(--on-container) 7%, transparent);
		color: var(--accent-text);
		transition:
			background-color 160ms,
			color 160ms;
	}

	span > :global(svg) {
		inline-size: 18px;
		block-size: 18px;
		transition: translate 180ms cubic-bezier(0.2, 0.8, 0.2, 1);
	}

	@media (hover: hover) {
		:global(.opens:hover) span {
			background: var(--container);
			color: var(--on-container);
		}

		:global(.opens:hover) span > :global(svg) {
			translate: 2.5px 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		span > :global(svg) {
			transition: none;
		}
	}
</style>
