<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import Self from './Ghost.svelte';

	interface Props {
		/** What is being loaded, for those who can't see that something is. */
		label: string;
		/** About as high as what comes. */
		height: number;
	}

	let { label, height }: Props = $props();
</script>

<!-- @component Keeps the place of something that is still loaded. -->
<div style:--height="{height}px" aria-busy="true" aria-label={label}></div>

{#snippet preview()}
	<div style="inline-size: 300px"><Self label="Loading the preview" height={120} /></div>
{/snippet}

<style>
	div {
		flex: 1;
		min-block-size: var(--height);
		border-radius: var(--r-md);
		background: color-mix(in srgb, var(--surface-sunken) 60%, transparent);
		animation: wait 1.2s ease-in-out infinite alternate;
	}

	@keyframes wait {
		to {
			opacity: 0.55;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		div {
			animation: none;
		}
	}
</style>
