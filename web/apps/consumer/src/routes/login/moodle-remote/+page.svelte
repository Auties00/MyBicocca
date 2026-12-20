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
	import {
		MOODLE_ACK_TIMEOUT_MS,
		MOODLE_RETURN_QUERY,
		MOODLE_STATE_QUERY,
		acknowledges,
		afterDelivery,
		leaveTokens,
		safeReturnPath
	} from '#lib/features/auth/moodleHandoff.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import Wordmark from '#lib/ui/Wordmark.svelte';

	type TabPhase = 'browsing' | 'closing' | 'delivered' | 'no_opener';

	let phase = $state<TabPhase>('browsing');

	/*
	 * The one-time state the onboarding opened this sign-in with, and its address to go back to: when
	 * no onboarding holding the state answers, the tokens are left under it and this tab goes back.
	 */
	const query = new URLSearchParams(window.location.search);
	const handoff = query.get(MOODLE_STATE_QUERY) || null;
	const returnTo = query.get(MOODLE_RETURN_QUERY);

	let channel: BroadcastChannel | null = null;
	let retryTimer: ReturnType<typeof setTimeout> | undefined;
	let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
	let closeFallbackTimer: ReturnType<typeof setTimeout> | undefined;
	let detachWindowListener: (() => void) | null = null;

	function cleanupDelivery(): void {
		clearTimeout(retryTimer);
		clearTimeout(timeoutTimer);
		clearTimeout(closeFallbackTimer);
		retryTimer = undefined;
		timeoutTimer = undefined;
		closeFallbackTimer = undefined;
		detachWindowListener?.();
		detachWindowListener = null;
		channel?.close();
		channel = null;
	}

	function sendToOpener(
		payload: MoodleAuthChannelMessage,
		onAck: () => void,
		onTimeout: () => void,
		timeoutMs: number
	): void {
		cleanupDelivery();
		let done = false;
		const finishAck = () => {
			if (done) return;
			done = true;
			cleanupDelivery();
			onAck();
		};

		// Same-origin window.opener fallback for browsers where BroadcastChannel is constrained.
		const onWindowMessage = (ev: MessageEvent<unknown>) => {
			if (ev.origin !== window.location.origin) return;
			const msg = ev.data as MoodleAuthChannelMessage | null;
			if (msg?.type === 'ack' && acknowledges(handoff, msg)) finishAck();
		};
		window.addEventListener('message', onWindowMessage);
		detachWindowListener = () => window.removeEventListener('message', onWindowMessage);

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
				if (msg?.type === 'ack' && acknowledges(handoff, msg)) finishAck();
			};
		}

		dispatch();
		retryTimer = setTimeout(() => {
			if (!done) dispatch();
		}, 150);
		timeoutTimer = setTimeout(() => {
			if (done) return;
			done = true;
			cleanupDelivery();
			onTimeout();
		}, timeoutMs);
	}

	/** Leaves the tokens for the onboarding under its state; false where storage is refused. */
	function leave(key: string, tokens: MoodleTokens): boolean {
		try {
			return leaveTokens(window.localStorage, key, tokens, Date.now());
		} catch {
			return false;
		}
	}

	function handleAuthenticated(tokens: MoodleTokens): void {
		phase = 'closing';
		const finish = (acknowledged: boolean) => {
			const next = afterDelivery(acknowledged, handoff);
			if (next === 'close') {
				window.close();
				closeFallbackTimer = setTimeout(() => {
					phase = 'delivered';
				}, 200);
			} else if (next === 'return' && handoff && leave(handoff, tokens)) {
				/* In place of this page: Back never comes to a sign-in already used. */
				window.location.replace(safeReturnPath(returnTo, window.location.origin, resolve('login')));
			} else {
				phase = 'no_opener';
			}
		};
		sendToOpener(
			{ type: 'tokens', tokens, ...(handoff ? { state: handoff } : {}) },
			() => finish(true),
			() => finish(false),
			MOODLE_ACK_TIMEOUT_MS
		);
	}

	function redirectToAppWithError(message: string): void {
		const target = new URL(resolve('login'), window.location.origin);
		target.searchParams.set('elearning_error', message);
		window.location.replace(target.toString());
	}

	function handleError(message: string): void {
		phase = 'closing';
		const closeOrRedirect = () => {
			window.close();
			closeFallbackTimer = setTimeout(() => {
				redirectToAppWithError(message);
			}, 150);
		};
		sendToOpener(
			{ type: 'error', message, ...(handoff ? { state: handoff } : {}) },
			closeOrRedirect,
			closeOrRedirect,
			350
		);
	}

	onDestroy(cleanupDelivery);
</script>

<svelte:head>
	<title>{m.onboarding_elearning_modal_title()} · {m.app_name()}</title>
</svelte:head>

{#if phase === 'browsing'}
	<main id="main" class="remote-tab" data-page-fill="viewport">
		<MoodleRemoteBrowser onauthenticated={handleAuthenticated} onerror={handleError} />
	</main>
{:else if phase === 'closing'}
	<main id="main" class="remote-tab" data-page-fill="viewport"></main>
{:else}
	<main id="main" class="callback-page">
		<div class="callback-card" role="status">
			<div class="mark">
				<Wordmark size={24} />
			</div>

			{#if phase === 'delivered'}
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
		background: #fff;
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
