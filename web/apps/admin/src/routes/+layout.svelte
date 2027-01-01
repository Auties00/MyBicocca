<script lang="ts">
	import '@mybicocca/styles';
	// After the styles, whose own font files are only in the consumer app.
	import '@fontsource-variable/instrument-sans/standard.css';
	import type { Snippet } from 'svelte';
	import { onNavigate } from '$app/navigation';
	import { turnPage } from '#lib/ui/hero.ts';

	let { children }: { children: Snippet } = $props();

	onNavigate(turnPage);
</script>

{@render children()}
