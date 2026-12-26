<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { storageAnswered } from '#lib/data/idb.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { resumeWhenStorageAnswers } from '#lib/data/storageResume.ts';
	import { reloadIfStarting, retryCode } from '#lib/data/preloadRecovery.ts';
	import { m } from '#lib/paraglide/messages.js';
	import ErrorState from '#lib/ui/ErrorState.svelte';

	/*
	 * Code that did not arrive (hooks.client.ts: `codeNotLoaded`) is loaded again by Retry, which
	 * fetches it first, then loads this same address (`retryCode`). By itself only as
	 * the app starts (once, as preloadRecovery.ts does): later the code a page left behind fails as
	 * well, and a reload then would undo the leaving.
	 */
	onMount(() => {
		if (page.error?.codeNotLoaded) reloadIfStarting({ code: page.error.failedCode ?? '' });
		// The storage was only slow (an old phone creating the database): once it answers, the page
		// goes on where it is, through the app lock, or reloads once per tab (storageResume.ts).
		if (page.error?.storageNotAnswering)
			void resumeWhenStorageAnswers({
				answered: storageAnswered,
				retry: () => session.retryLoad(),
				// eslint-disable-next-line svelte/no-navigation-without-resolve -- the address it is at
				goOn: () => goto(location.href, { replaceState: true, invalidateAll: true }),
				reload: () => location.reload(),
				storage: (() => {
					try {
						return sessionStorage;
					} catch {
						return null;
					}
				})(),
				history
			});
	});
	let retrying = $state(false);
	let left = false;
	onDestroy(() => (left = true));
	function retry() {
		if (!page.error?.codeNotLoaded) return location.reload();
		if (retrying) return;
		retrying = true;
		void retryCode(() => !left);
	}

	const message = $derived(
		page.error?.storageNotAnswering
			? m.common_error_storage_not_answering()
			: page.error?.codeNotLoaded
				? m.common_error_network()
				: page.status === 404
					? m.common_error_not_found()
					: m.common_error_unexpected()
	);
</script>

<svelte:head>
	<title>{m.ui_error_title()} · {m.app_name()}</title>
</svelte:head>

<main class={['page', { pinned: page.error?.storageNotAnswering }]}>
	<ErrorState size="page" {message} {retrying} onretry={page.status === 404 ? undefined : retry} />
</main>

<style>
	.page {
		display: grid;
		place-items: center;
		min-block-size: 100dvh;
		padding: var(--sp-4) calc(var(--sp-4) + var(--safe-right)) var(--sp-4)
			calc(var(--sp-4) + var(--safe-left));
	}

	/*
	 * A long text with one way on: where it is taller than the window (large type, a phone on its side)
	 * the button stays at the bottom edge, and the text goes on behind it.
	 */
	.pinned :global(.error) {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
	}

	.pinned :global(.action) {
		position: sticky;
		inset-block-end: 0;
		display: grid;
		justify-items: center;
		inline-size: 100%;
		margin-block-start: 0;
		padding-block: 14px max(14px, env(safe-area-inset-bottom));
		background: var(--bg);
	}
</style>
