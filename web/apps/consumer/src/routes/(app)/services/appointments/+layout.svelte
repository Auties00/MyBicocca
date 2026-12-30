<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import AppointmentsPage from '#lib/features/appointments/components/AppointmentsPage.svelte';
	import { compact } from '#lib/ui/media.ts';

	interface Props {
		/** An appointment alone, where the list has no room beside or under it. */
		children: Snippet;
	}

	let { children }: Props = $props();

	const open = $derived(page.params.code);
</script>

<!-- From 600 px up an appointment is a pane over the list, on a phone a page of its own. -->
{#if open !== undefined && compact.current}
	{@render children()}
{:else}
	<AppointmentsPage code={open} />
{/if}
