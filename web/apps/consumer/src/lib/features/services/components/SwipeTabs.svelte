<script lang="ts">
	import type { Snippet } from 'svelte';
	import { swipeTabs } from '../swipeTabs.ts';

	interface Props {
		/** A part of a page with a row of `Tabs` in it. */
		children: Snippet;
	}

	let { children }: Props = $props();
</script>

<!-- A finger drawn sideways turns to the next tab; up and down stays the page's scroll. -->
<div class="swipe" {@attach swipeTabs}>{@render children()}</div>

<style>
	.swipe {
		min-inline-size: 0;
		touch-action: pan-y pinch-zoom;
	}

	:global(html[data-pinched]) .swipe {
		touch-action: manipulation;
	}
</style>
