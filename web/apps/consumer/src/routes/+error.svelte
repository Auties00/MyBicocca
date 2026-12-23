<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { reloadIfStarting } from '#lib/data/preloadRecovery.ts';
	import { m } from '#lib/paraglide/messages.js';
	import ErrorState from '#lib/ui/ErrorState.svelte';

	/*
	 * Code that did not arrive (hooks.client.ts: `codeNotLoaded`) is loaded again by Retry, which
	 * asks the service worker, or the network once more, for this same address. By itself only as
	 * the app starts (once, as preloadRecovery.ts does): later the code a page left behind fails as
	 * well, and a reload then would undo the leaving.
	 */
	onMount(() => {
		if (page.error?.codeNotLoaded) reloadIfStarting({ code: page.error.failedCode ?? '' });
	});
	const message = $derived(
		page.error?.codeNotLoaded
			? m.common_error_network()
			: page.status === 404
				? m.common_error_not_found()
				: m.common_error_unexpected()
	);
</script>

<svelte:head>
	<title>{m.ui_error_title()} · {m.app_name()}</title>
</svelte:head>

<main class="page">
	<ErrorState
		size="page"
		{message}
		onretry={page.status === 404 ? undefined : () => location.reload()}
	/>
</main>

<style>
	.page {
		display: grid;
		place-items: center;
		min-block-size: 100dvh;
		padding: var(--sp-4);
	}
</style>
