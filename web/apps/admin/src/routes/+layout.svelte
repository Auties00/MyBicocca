<script lang="ts">
	import '@mybicocca/styles';
	// After the styles, whose own font files are only in the consumer app.
	import '@fontsource-variable/instrument-sans/standard.css';
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

{@render children()}
