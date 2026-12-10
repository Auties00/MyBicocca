<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import IconCheck from '~icons/ph/check-bold';
	import IconShieldWarning from '~icons/ph/shield-warning';
	import { resolve } from '$app/paths';
	import {
		MOODLE_AUTH_CHANNEL,
		markMoodleProtocolHandlerConfirmed,
		parseMoodleCallbackUrl,
		type MoodleAuthChannelMessage
	} from '#lib/api/auth/moodleAuth.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import Spinner from '#lib/ui/Spinner.svelte';
	import Wordmark from '#lib/ui/Wordmark.svelte';

	type CallbackPhase = 'delivering' | 'delivered' | 'no_opener' | 'invalid';

	let phase = $state<CallbackPhase>('delivering');

	let channel: BroadcastChannel | null = null;
	let retryTimer: ReturnType<typeof setTimeout> | undefined;
	let timeoutTimer: ReturnType<typeof setTimeout> | undefined;

	function cleanup(): void {
		clearTimeout(retryTimer);
		clearTimeout(timeoutTimer);
		retryTimer = undefined;
		timeoutTimer = undefined;
		channel?.close();
		channel = null;
	}

	onMount(() => {
		const rawUrl = new URLSearchParams(window.location.search).get('url') ?? '';
		// Immediately scrub the sensitive token payload from the URL bar and session history.
		window.history.replaceState(null, '', window.location.pathname);

		const tokens = parseMoodleCallbackUrl(rawUrl);
		if (!tokens) {
			phase = 'invalid';
			return;
		}

		markMoodleProtocolHandlerConfirmed();

		if (typeof BroadcastChannel !== 'function') {
			phase = 'no_opener';
			return;
		}

		const bc = new BroadcastChannel(MOODLE_AUTH_CHANNEL);
		channel = bc;
		const payload: MoodleAuthChannelMessage = { type: 'tokens', tokens };

		bc.onmessage = (event: MessageEvent<unknown>) => {
			const msg = event.data as MoodleAuthChannelMessage | null;
			if (msg?.type === 'ack') {
				phase = 'delivered';
				cleanup();
				window.close();
			}
		};

		bc.postMessage(payload);
		retryTimer = setTimeout(() => {
			if (phase === 'delivering') bc.postMessage(payload);
		}, 180);
		timeoutTimer = setTimeout(() => {
			if (phase === 'delivering') {
				phase = 'no_opener';
				cleanup();
			}
		}, 1_000);
	});

	onDestroy(cleanup);
</script>

<svelte:head>
	<title>{m.onboarding_elearning_callback_title()} · {m.app_name()}</title>
</svelte:head>

<main id="main" class="callback-page">
	<div class="callback-card" role={phase === 'invalid' ? 'alert' : 'status'}>
		<div class="mark">
			<Wordmark size={24} />
		</div>

		{#if phase === 'delivering'}
			<Spinner size={28} />
			<h1>{m.onboarding_elearning_completing()}</h1>
		{:else if phase === 'delivered'}
			<span class="badge ok"><IconCheck aria-hidden="true" /></span>
			<h1>{m.onboarding_elearning_callback_title()}</h1>
			<p>{m.onboarding_elearning_callback_body()}</p>
			<Button variant="solid" onclick={() => window.close()}>
				{m.onboarding_elearning_callback_close()}
			</Button>
		{:else if phase === 'no_opener'}
			<span class="badge ok"><IconCheck aria-hidden="true" /></span>
			<h1>{m.onboarding_elearning_callback_title()}</h1>
			<p>{m.onboarding_elearning_callback_no_opener()}</p>
			<Button variant="solid" href={resolve('login')}>
				{m.auth_back_to_app()}
			</Button>
		{:else}
			<span class="badge danger"><IconShieldWarning aria-hidden="true" /></span>
			<h1>{m.onboarding_error_elearning_title()}</h1>
			<p>{m.onboarding_elearning_callback_invalid()}</p>
			<Button variant="solid" href={resolve('login')}>
				{m.auth_back_to_app()}
			</Button>
		{/if}
	</div>
</main>

<style>
	.callback-page {
		display: grid;
		place-items: center;
		min-block-size: 100dvh;
		padding: 24px var(--gutter);
		background: var(--bg);
		color: var(--text);
	}

	.callback-card {
		display: grid;
		justify-items: center;
		gap: 16px;
		inline-size: 100%;
		max-inline-size: 420px;
		padding: 36px 28px;
		border-radius: var(--r-xl);
		background: var(--surface);
		box-shadow: var(--elev-3), var(--inner-light);
		text-align: center;
	}

	.mark {
		margin-block-end: 4px;
	}

	.badge {
		display: grid;
		place-items: center;
		inline-size: 56px;
		block-size: 56px;
		border-radius: 20px;
	}

	.badge.ok {
		background: var(--success-container);
		color: var(--on-success-container);
	}

	.badge.danger {
		background: var(--danger-container);
		color: var(--on-danger-container);
	}

	.badge :global(svg) {
		inline-size: 28px;
		block-size: 28px;
	}

	h1 {
		margin: 0;
		font: var(--type-title-m);
		text-wrap: balance;
	}

	p {
		margin: 0;
		max-inline-size: 36ch;
		color: var(--text-muted);
		font: var(--type-ui);
		font-weight: 400;
		text-wrap: pretty;
	}
</style>
