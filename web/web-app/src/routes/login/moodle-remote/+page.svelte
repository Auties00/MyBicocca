<script lang="ts">
	import { onDestroy } from 'svelte';
	import IconCheck from '~icons/ph/check-bold';
	import { resolve } from '$app/paths';
	import {
		MOODLE_AUTH_CHANNEL,
		type MoodleAuthChannelMessage,
		type MoodleTokens
	} from '#lib/api/auth/moodleAuth.ts';
	import MoodleRemoteBrowser from '#lib/features/auth/components/MoodleRemoteBrowser.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import Spinner from '#lib/ui/Spinner.svelte';
	import Wordmark from '#lib/ui/Wordmark.svelte';

	type TabPhase = 'browsing' | 'delivering' | 'delivered' | 'no_opener';

	let phase = $state<TabPhase>('browsing');

	let channel: BroadcastChannel | null = null;
	let retryTimer: ReturnType<typeof setTimeout> | undefined;
	let timeoutTimer: ReturnType<typeof setTimeout> | undefined;

	function cleanupDelivery(): void {
		clearTimeout(retryTimer);
		clearTimeout(timeoutTimer);
		retryTimer = undefined;
		timeoutTimer = undefined;
		channel?.close();
		channel = null;
	}

	function handleAuthenticated(tokens: MoodleTokens): void {
		phase = 'delivering';
		const payload: MoodleAuthChannelMessage = { type: 'tokens', tokens };

		const markDelivered = () => {
			if (phase === 'delivered') return;
			phase = 'delivered';
			cleanupDelivery();
			window.close();
		};

		// Same-origin window.opener fallback for browsers where BroadcastChannel is constrained.
		const onWindowMessage = (ev: MessageEvent<unknown>) => {
			if (ev.origin !== window.location.origin) return;
			const msg = ev.data as MoodleAuthChannelMessage | null;
			if (msg?.type === 'ack') {
				window.removeEventListener('message', onWindowMessage);
				markDelivered();
			}
		};
		window.addEventListener('message', onWindowMessage);

		const dispatch = () => {
			channel?.postMessage(payload);
			try {
				if (window.opener && !window.opener.closed) {
					window.opener.postMessage(payload, window.location.origin);
				}
			} catch {
				// Ignore cross-origin opener errors.
			}
		};

		if (typeof BroadcastChannel === 'function') {
			const bc = new BroadcastChannel(MOODLE_AUTH_CHANNEL);
			channel = bc;
			bc.onmessage = (event: MessageEvent<unknown>) => {
				const msg = event.data as MoodleAuthChannelMessage | null;
				if (msg?.type === 'ack') {
					window.removeEventListener('message', onWindowMessage);
					markDelivered();
				}
			};
		}

		dispatch();
		retryTimer = setTimeout(() => {
			if (phase === 'delivering') dispatch();
		}, 200);
		timeoutTimer = setTimeout(() => {
			if (phase === 'delivering') {
				window.removeEventListener('message', onWindowMessage);
				phase = 'no_opener';
				cleanupDelivery();
			}
		}, 1_400);
	}

	onDestroy(cleanupDelivery);
</script>

<svelte:head>
	<title>{m.onboarding_elearning_modal_title()} · {m.app_name()}</title>
</svelte:head>

{#if phase === 'browsing'}
	<main id="main" class="remote-tab" data-page-fill="viewport">
		<MoodleRemoteBrowser onauthenticated={handleAuthenticated} />
	</main>
{:else}
	<main id="main" class="callback-page">
		<div class="callback-card" role="status">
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
			{:else}
				<span class="badge ok"><IconCheck aria-hidden="true" /></span>
				<h1>{m.onboarding_elearning_callback_title()}</h1>
				<p>{m.onboarding_elearning_callback_no_opener()}</p>
				<Button variant="solid" href={resolve('login')}>
					{m.auth_back_to_app()}
				</Button>
			{/if}
		</div>
	</main>
{/if}

<style>
	.remote-tab {
		inline-size: 100%;
		block-size: var(--vv-height, 100dvh);
		overflow: hidden;
		background: var(--bg);
	}

	.callback-page {
		display: grid;
		place-items: center;
		min-block-size: var(--vv-height, 100dvh);
		padding: calc(24px + var(--safe-top)) var(--gutter)
			calc(24px + var(--safe-bottom) + var(--chrome-bottom));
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
