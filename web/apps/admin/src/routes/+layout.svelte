<script lang="ts">
	import '@mybicocca/styles';
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

{@render children()}
