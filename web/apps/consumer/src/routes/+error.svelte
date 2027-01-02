<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { session } from '#lib/data/session.svelte.ts';
	import { signInAnyway } from '#lib/data/signInAnyway.ts';
	import { canKeepSignIn, readableAgain } from '#lib/data/startFailure.ts';
	import { resumeWhenStorageAnswers } from '#lib/data/storageResume.ts';
	import { reloadIfStarting, retryCode } from '#lib/data/preloadRecovery.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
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
		// goes on where it is, through the app lock, or reloads once per tab (storageResume.ts). A read
		// that failed is made again at once.
		if (page.error?.storageNotAnswering)
			void resumeWhenStorageAnswers({
				answered: readableAgain,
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
			}).then(async (end) => {
				// The demo has no sign-in.
				if (!__DEMO__ && end === 'stays' && session.accountsUnread)
					signInOffered = await canKeepSignIn();
			});
	});
	/* The accounts could not be read, nor again, nor after the page's own reload: Retry alone may never do. */
	let signInOffered = $state(false);
	function signIn() {
		signInAnyway();
		const login = resolve('login');
		// A setup under way goes on at its step.
		const to = page.url.pathname.startsWith(login) ? location.href : login;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- the address it is at, or resolved
		void goto(to, { replaceState: true, invalidateAll: true });
	}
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
				: m.common_error_unexpected()
	);
	const notFound = $derived(
		page.status === 404 && !page.error?.storageNotAnswering && !page.error?.codeNotLoaded
	);
	/* Without the storage or the code no other page opens either: only Retry helps there. */
	const elsewhere = $derived(!page.error?.storageNotAnswering && !page.error?.codeNotLoaded);
</script>

<svelte:head>
	<title>{notFound ? m.ui_not_found_title() : m.ui_error_title()} · {m.app_name()}</title>
</svelte:head>

{#snippet toCalendar()}
	<!-- Loaded anew: what failed may be left in the page. -->
	<Button href={resolve('calendar')} data-sveltekit-reload>{m.ui_to_calendar()}</Button>
{/snippet}

<main class={['page', { pinned: page.error?.storageNotAnswering }]}>
	{#snippet anyway()}
		<Button variant="ghost" onclick={signIn}>{m.common_error_storage_sign_in()}</Button>
	{/snippet}
	{#if notFound}
		<EmptyState size="page" title={m.ui_not_found_title()} action={toCalendar} />
	{:else}
		<ErrorState
			size="page"
			{message}
			asked={signInOffered}
			{retrying}
			onretry={retry}
			action={signInOffered ? anyway : elsewhere ? toCalendar : undefined}
		/>
	{/if}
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
		padding-block: 14px max(14px, var(--safe-bottom, 0px));
		background: var(--bg);
	}
</style>
