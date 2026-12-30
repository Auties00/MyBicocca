<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import BookingsPage from '#lib/features/library/components/BookingsPage.svelte';
	import ReservationPage from '#lib/features/library/components/ReservationPage.svelte';
	import { compact } from '#lib/ui/media.ts';

	interface Props {
		children: Snippet;
	}

	let { children }: Props = $props();

	const id = $derived(page.params.id === undefined ? undefined : Number(page.params.id));
</script>

<!-- From 600 px a booking opens in a pane over its lists, which stay as they are; below, it is a page. -->
{#if compact.current && id !== undefined}
	<ReservationPage {id} />
{:else}
	<BookingsPage open={id} />
{/if}
{@render children()}
