<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		open = $bindable(),
		children,
		footer
	}: { open: boolean; children?: Snippet; footer?: Snippet } = $props();
</script>

{#if open}
	{@render children?.()}
	{@render footer?.()}
	<button onclick={() => (open = false)}>Chiudi</button>
{/if}
