<script lang="ts">
	import { onDestroy } from 'svelte';
	import IconCheck from '~icons/ph/check-bold';
	import IconWarning from '~icons/ph/warning-circle';
	import { resolve } from '$app/paths';
	import {
		MOODLE_AUTH_CHANNEL,
		type MoodleAuthChannelMessage,
		type MoodleTokens
	} from '#lib/api/auth/moodleAuth.ts';
	import MoodleRemoteBrowser from '#lib/features/auth/components/MoodleRemoteBrowser.svelte';
	import {
		acknowledges,
		failureAddress,
		finishSignIn,
		leaveFailure,
		leaveTokens,
		readSignInQuery,
		type SignInOutcome
	} from '#lib/features/auth/moodleHandoff.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import Wordmark from '#lib/ui/Wordmark.svelte';

	type TabPhase = 'browsing' | 'closing' | 'delivered' | 'no_opener';

	let phase = $state<TabPhase>('browsing');

	/*
	 * The one-time state this sign-in was opened with, the onboarding to go back to (checked) and
	 * whether it is this very tab: the tokens are sealed under the state, and the tab holding it is
	 * only woken (see `moodleHandoff.ts`). Nothing secret is in the address or kept here.
	 */
	const onboardingPath = resolve('login');
	const handoff = readSignInQuery(window.location.search, window.location.origin, onboardingPath);
	const answers = (msg: MoodleAuthChannelMessage) =>
		msg.type === 'ack' && acknowledges(handoff.state, msg);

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

	/** Says `payload` to the opener, and on the channel unless it is for the opener alone. */
	function sendToOpener(
		payload: MoodleAuthChannelMessage,
		onAck: () => void,
		onTimeout: () => void,
		timeoutMs: number,
		openerOnly = false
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
			if (msg && answers(msg)) finishAck();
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

		if (!openerOnly && typeof BroadcastChannel === 'function') {
			const bc = new BroadcastChannel(MOODLE_AUTH_CHANNEL);
			channel = bc;
			bc.onmessage = (event: MessageEvent<unknown>) => {
				const msg = event.data as MoodleAuthChannelMessage | null;
				if (msg && answers(msg)) finishAck();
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

	function apply(outcome: SignInOutcome): void {
		if (outcome.kind === 'close') {
			window.close();
			closeFallbackTimer = setTimeout(() => {
				phase = 'delivered';
			}, 200);
		} else if (outcome.kind === 'return') {
			/* In place of this page: Back never comes to a sign-in already used. */
			window.location.replace(outcome.to);
		} else if (outcome.kind === 'back') {
			/* To the entry it came from, the onboarding's own; the address should that fail. */
			closeFallbackTimer = setTimeout(() => window.location.replace(outcome.to), 1_500);
			history.back();
		} else {
			phase = 'no_opener';
		}
	}

	function handleAuthenticated(tokens: MoodleTokens): void {
		phase = 'closing';
		void finishSignIn(tokens, handoff, {
			leave: (state, sealed) => leaveTokens(state, sealed, Date.now()),
			acknowledged: (state, ms) =>
				new Promise<boolean>((done) =>
					sendToOpener(
						{ type: 'ready', state },
						() => done(true),
						() => done(false),
						ms
					)
				),
			/* No state kept: the tokens go to the window that opened this one, never the channel. */
			toOpener: (sealed, ms) =>
				new Promise<boolean>((done) =>
					sendToOpener(
						{ type: 'tokens', tokens: sealed },
						() => done(true),
						() => done(false),
						ms,
						true
					)
				)
		}).then(apply);
	}

	function handleError(message: string): void {
		phase = 'closing';
		/*
		 * Back to the onboarding it came from, which puts its progress back and shows the failure: by
		 * a code, never this text, which an address could carry from anyone.
		 */
		const failed = failureAddress(handoff, onboardingPath, 'signin_failed');
		const { state } = handoff;
		if (handoff.sameTab && handoff.returnPath !== null && state !== null) {
			void leaveFailure(state, 'signin_failed', Date.now()).then((noted) =>
				noted ? apply({ kind: 'back', to: failed }) : window.location.replace(failed)
			);
			return;
		}
		const closeOrRedirect = () => {
			window.close();
			closeFallbackTimer = setTimeout(() => window.location.replace(failed), 150);
		};
		sendToOpener(
			{ type: 'error', message, ...(handoff.state ? { state: handoff.state } : {}) },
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
				<span class="badge warn"><IconWarning aria-hidden="true" /></span>
				<h1>{m.onboarding_elearning_undelivered_title()}</h1>
				<p>{m.onboarding_elearning_undelivered_body()}</p>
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

	.badge.warn {
		background: var(--warning-container);
		color: var(--on-warning-container);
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
