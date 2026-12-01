<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import AuthFrame from '#lib/features/auth/components/AuthFrame.svelte';
	import MoodleConnectProblem from '#lib/features/auth/components/MoodleConnectProblem.svelte';
	import { MoodleConnection } from '#lib/features/auth/moodleConnect.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import Spinner from '#lib/ui/Spinner.svelte';

	/* Long enough to read that it worked before the window goes. */
	const CLOSE_AFTER_MS = 900;

	const connection = new MoodleConnection();
	let received = $state(true);

	onMount(() => {
		const link = location.hash.slice(1);
		void (async () => {
			await tick();
			// The link holds the token: it leaves the address bar and this history entry at once
			replaceState(resolve('auth/moodle'), {});
			received = link !== '';
			await connection.submit(link);
			// Only a window the app opened closes this way; any other keeps the button below
			if (connection.connected) setTimeout(() => window.close(), CLOSE_AFTER_MS);
		})();
	});
</script>

<svelte:head>
	<title>{m.auth_moodle_title()}</title>
</svelte:head>

<AuthFrame>
	<div class="page" data-auth-column="narrow">
		<h1>{m.auth_moodle_title()}</h1>
		{#if connection.connected}
			<p role="status">{m.auth_moodle_done()}</p>
			{#if connection.connected.limited}
				<p class="muted">{m.auth_moodle_done_limited()}</p>
			{/if}
			<p class="muted">{m.auth_moodle_close()}</p>
		{:else if !received}
			<p role="alert">{m.auth_moodle_error_link()}</p>
		{:else if connection.failure}
			<MoodleConnectProblem {connection} />
		{:else}
			<p class="waiting" role="status">
				<Spinner size={20} />
				{m.auth_moodle_connecting()}
			</p>
		{/if}
		{#if !connection.pending}
			<Button variant="tonal" href={resolve('calendar')}>{m.auth_moodle_open_app()}</Button>
		{/if}
	</div>
</AuthFrame>

<style>
	.page {
		display: grid;
		gap: 16px;
		inline-size: 100%;
		max-inline-size: var(--column);
		margin: auto;
		padding-block: var(--sp-7);
	}

	.page > :global(.btn) {
		justify-self: start;
	}

	h1 {
		font: var(--type-title-m, var(--type-title-s));
	}

	.muted {
		color: var(--text-muted);
	}

	.waiting {
		display: flex;
		align-items: center;
		gap: 10px;
	}
</style>
