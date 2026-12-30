<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import BookedPage from '#lib/features/exams/components/BookedPage.svelte';
	import { compact } from '#lib/ui/media.ts';

	interface Props {
		/** A booking alone, where the list has no room beside or under it. */
		children: Snippet;
	}

	let { children }: Props = $props();

	const open = $derived(page.params.id);
</script>

<!-- From 600 px up a booking is a pane over the list, on a phone a page of its own. -->
{#if open !== undefined && compact.current}
	{@render children()}
{:else}
	<BookedPage slug={open} />
{/if}
