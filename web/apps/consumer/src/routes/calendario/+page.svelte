<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { keepPendingCalendar } from '#lib/features/calendars/pending.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Spinner from '#lib/ui/Spinner.svelte';

	/*
	 * A shared calendar's link: the calendar rides in the fragment, which stays in the browser. It
	 * waits in the tab while the calendar opens, through sign-in when nobody is signed in, and the
	 * calendar shows its preview.
	 */
	onMount(() => {
		const fragment = location.hash.slice(1);
		if (fragment !== '') keepPendingCalendar(fragment);
		void goto(resolve('/(app)/calendar'), { replace: true });
	});
</script>

<svelte:head>
	<title>{m.calendars_import_title()} · {m.app_name()}</title>
</svelte:head>

<p class="opening" role="status"><Spinner size={18} />{m.calendars_import_opening()}</p>

<style>
	.opening {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 10px;
		min-block-size: 60dvh;
		color: var(--text-muted);
		font: var(--type-meta);
	}
</style>
