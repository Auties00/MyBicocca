<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import Self from './Ghost.svelte';
	import Loading from './Loading.svelte';

	interface Props {
		/** What is being loaded, for those who can't see that something is. */
		label: string;
		/** About as high as what comes. */
		height: number;
		/** It only breathes, where several wait next to each other. */
		plain?: boolean;
	}

	let { label, height, plain = false }: Props = $props();
</script>

<!-- @component Keeps the place of something that is still loaded. -->
<div class={{ plain }} style:--height="{height}px" aria-busy="true" aria-label={label}>
	{#if !plain}<Loading size={Math.max(32, Math.min(64, Math.round(height / 5)))} />{/if}
</div>

{#snippet preview()}
	<div style="display: grid; gap: 12px; inline-size: 300px">
		<Self label="Loading the preview" height={120} />
		<Self label="Loading the preview" height={80} plain />
	</div>
{/snippet}

<style>
	div {
		display: grid;
		flex: 1;
		place-items: center;
		min-block-size: var(--height);
		border-radius: var(--ghost-round, var(--r-md));
		background: var(--ghost, color-mix(in srgb, var(--surface-sunken) 60%, transparent));
	}

	@media (prefers-reduced-motion: no-preference) {
		.plain {
			animation: wait 1.2s 200ms ease-in-out infinite alternate;
		}
	}

	@keyframes wait {
		to {
			opacity: 0.55;
		}
	}
</style>
