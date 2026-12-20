<script lang="ts">
	import { onDestroy, onMount, untrack } from 'svelte';
	import IconArrowSquareOut from '~icons/ph/arrow-square-out';
	import IconBrowser from '~icons/ph/browser';
	import {
		MOODLE_AUTH_CHANNEL,
		openRemoteMoodleLoginPopup,
		prewarmRemoteMoodleBrowser,
		type MoodleAuthChannelMessage,
		type MoodleTokens
	} from '#lib/api/auth/moodleAuth.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Spinner from '#lib/ui/Spinner.svelte';

	interface Props {
		/** Called once Moodle mobile tokens arrive from the remote sign-in tab. */
		onauthenticated: (tokens: MoodleTokens) => void | Promise<void>;
		/** Optional callback when the remote sign-in tab closes due to an error. */
		onerror?: (message: string) => void;
		/** Tab already opened synchronously inside the opener's click handler, if any. */
		initialPopup?: Window | null;
		/** Opens the sign-in again; by default without a state. */
		launch?: () => Window | null;
		/**
		 * Whether a sign-in's message is for this flow, by the state it was opened with: by default
		 * only those opened without one. Only the flow it is for answers it.
		 */
		accepts?: (state: string | undefined) => boolean;
	}

	let {
		onauthenticated,
		onerror,
		initialPopup = null,
		launch = () => openRemoteMoodleLoginPopup(),
		accepts = (state) => state === undefined
	}: Props = $props();

	const launchedOnOpen = untrack(() => initialPopup);

	let stage = $state<'ready' | 'waiting'>(launchedOnOpen ? 'waiting' : 'ready');
	let popupClosedEarly = $state(false);
	let authError = $state<string | null>(null);

	let activePopup: Window | null = launchedOnOpen;
	let channel: BroadcastChannel | null = null;
	let closePollTimer: ReturnType<typeof setInterval> | undefined;
	let closeGraceTimer: ReturnType<typeof setTimeout> | undefined;
	let handled = false;

	function stopWatchingPopup(): void {
		clearInterval(closePollTimer);
		clearTimeout(closeGraceTimer);
		closePollTimer = undefined;
		closeGraceTimer = undefined;
	}

	function watchPopup(win: Window | null): void {
		stopWatchingPopup();
		activePopup = win;
		if (!win) return;
		closePollTimer = setInterval(() => {
			if (handled) {
				stopWatchingPopup();
				return;
			}
			try {
				if (win.closed) {
					stopWatchingPopup();
					// Brief grace window in case the tab closed right as the callback finished.
					closeGraceTimer = setTimeout(() => {
						if (!handled && stage === 'waiting') popupClosedEarly = true;
					}, 500);
				}
			} catch {
				stopWatchingPopup();
			}
		}, 700);
	}

	function launchRemote(): void {
		popupClosedEarly = false;
		authError = null;
		stage = 'waiting';
		const win = launch();
		watchPopup(win);
	}

	function completeTokens(tokens: MoodleTokens, replyAck: () => void): void {
		if (handled) return;
		handled = true;
		stopWatchingPopup();
		replyAck();
		try {
			activePopup?.close();
		} catch {
			// Ignore cross-origin close restrictions.
		}
		void onauthenticated(tokens);
	}

	function handleRemoteError(message: string, replyAck: () => void): void {
		if (handled) return;
		stopWatchingPopup();
		replyAck();
		try {
			activePopup?.close();
		} catch {
			// Ignore cross-origin close restrictions.
		}
		activePopup = null;
		popupClosedEarly = false;
		if (onerror) {
			handled = true;
			onerror(message);
		} else {
			authError = message;
			stage = 'ready';
		}
	}

	onMount(() => {
		if (!activePopup) {
			prewarmRemoteMoodleBrowser();
		}

		let bc: BroadcastChannel | null = null;
		if (typeof BroadcastChannel === 'function') {
			bc = new BroadcastChannel(MOODLE_AUTH_CHANNEL);
			channel = bc;
			bc.onmessage = (event: MessageEvent<unknown>) => {
				const msg = event.data as MoodleAuthChannelMessage | null;
				if (msg?.type === 'ack' || !msg || !accepts(msg.state)) return;
				const replyAck = () =>
					bc?.postMessage({ type: 'ack', state: msg.state } satisfies MoodleAuthChannelMessage);
				if (msg.type === 'tokens') {
					completeTokens(msg.tokens, replyAck);
				} else if (msg.type === 'error') {
					handleRemoteError(msg.message, replyAck);
				}
			};
		}

		const onWindowMessage = (event: MessageEvent<unknown>) => {
			if (event.origin !== window.location.origin) return;
			const msg = event.data as MoodleAuthChannelMessage | null;
			if (msg?.type === 'ack' || !msg || !accepts(msg.state)) return;
			const replyAck = () => {
				try {
					(event.source as Window | null)?.postMessage(
						{ type: 'ack', state: msg.state } satisfies MoodleAuthChannelMessage,
						window.location.origin
					);
				} catch {
					// Ignore closed source window.
				}
			};
			if (msg.type === 'tokens') {
				completeTokens(msg.tokens, replyAck);
			} else if (msg.type === 'error') {
				handleRemoteError(msg.message, replyAck);
			}
		};
		window.addEventListener('message', onWindowMessage);

		if (activePopup) watchPopup(activePopup);

		return () => {
			window.removeEventListener('message', onWindowMessage);
		};
	});

	onDestroy(() => {
		stopWatchingPopup();
		channel?.close();
		channel = null;
	});
</script>

<div class="auth-flow">
	{#if stage === 'waiting'}
		<div class="waiting-state" role="status">
			<Spinner size={28} />
			<h3>{m.onboarding_elearning_local_waiting_title()}</h3>
			<p>{m.onboarding_elearning_local_waiting_body()}</p>
		</div>

		{#if popupClosedEarly}
			<Banner tone="warning" message={m.onboarding_elearning_remote_closed_hint()} />
		{/if}

		<div class="actions">
			<Button variant="tonal" size="lg" full icon={IconArrowSquareOut} onclick={launchRemote}>
				{m.onboarding_elearning_local_reopen_cta()}
			</Button>
		</div>
	{:else}
		<div class="intro-row">
			<span class="icon-badge"><IconBrowser aria-hidden="true" /></span>
			<p class="intro-copy">{m.onboarding_elearning_body()}</p>
		</div>

		{#if authError}
			<Banner tone="danger" role="alert" message={authError} />
		{/if}

		<div class="actions">
			<Button variant="solid" size="lg" full icon={IconArrowSquareOut} onclick={launchRemote}>
				{m.onboarding_elearning_local_open_cta()}
			</Button>
		</div>
	{/if}
</div>

<style>
	.auth-flow {
		display: grid;
		gap: 18px;
	}

	.intro-row {
		display: flex;
		align-items: center;
		gap: 12px;
	}

	.icon-badge {
		display: grid;
		place-items: center;
		inline-size: 44px;
		block-size: 44px;
		flex-shrink: 0;
		border-radius: var(--r-md);
		background: var(--container);
		color: var(--accent-text);
		box-shadow: var(--inner-light);
	}

	.icon-badge :global(svg) {
		inline-size: 22px;
		block-size: 22px;
	}

	.intro-copy {
		margin: 0;
		color: var(--text-muted);
		font: var(--type-meta);
		text-wrap: pretty;
	}

	.waiting-state {
		display: grid;
		justify-items: center;
		gap: 10px;
		padding: 16px 8px 4px;
		text-align: center;
	}

	.waiting-state h3 {
		margin: 0;
		font: var(--type-title-m);
	}

	.waiting-state p {
		margin: 0;
		max-inline-size: 36ch;
		color: var(--text-muted);
		font: var(--type-ui);
		font-weight: 400;
		text-wrap: pretty;
	}

	.actions {
		display: grid;
		gap: 8px;
	}
</style>
