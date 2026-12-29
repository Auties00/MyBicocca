<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import Self from './Code.svelte';

	/** The code printed on a beacon's case. */
	let { code }: { code: string } = $props();
</script>

<span class="code" translate="no">{code}</span>

{#snippet preview()}
	<div><Self code="K4M2" /></div>
{/snippet}

<style>
	.code {
		flex: none;
		padding: 1px 6px;
		border-radius: 6px;
		background: color-mix(in oklab, var(--text) 10%, transparent);
		color: var(--text);
		font: 700 0.75rem / 1.5 var(--font-mono);
		white-space: nowrap;
	}
</style>
