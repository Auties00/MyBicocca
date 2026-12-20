<script lang="ts">
	import { onDestroy, onMount, untrack } from 'svelte';
	import { v4 as randomUUID } from 'uuid';
	import IconArrowSquareOut from '~icons/ph/arrow-square-out';
	import IconBrowser from '~icons/ph/browser';
	import {
		MOODLE_AUTH_CHANNEL,
		MOODLE_REMOTE_PATH,
		openRemoteMoodleLoginPopup,
		prewarmRemoteMoodleBrowser,
		type MoodleAuthChannelMessage,
		type MoodleTokens
	} from '#lib/api/auth/moodleAuth.ts';
	import {
		canKeepHandoffs,
		openHandoff,
		remoteLoginUrl,
		routeSignInMessage,
		takeTokens,
		type SignInMessageAction
	} from '../moodleHandoff.ts';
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
		/** Opens the sign-in again; by default under a state of this flow's own. */
		launch?: () => Window | null;
		/**
		 * Whether a sign-in's state is one this flow opened: by default those of its own launches.
		 * Only the flow holding the state takes the tokens and answers.
		 */
		accepts?: (state: string) => boolean;
	}

	/** The states this flow opened sign-ins under, when it opens them itself. */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping nothing renders
	const issued = new Set<string>();

	/**
	 * Opens the sign-in under a new state, kept before the tokens can come (see `moodleHandoff.ts`);
	 * where nothing can be kept, without one, the tokens then handed to this window alone. With no
	 * window at all, it says the browser can't.
	 */
	function launchOwn(): Window | null {
		const origin = window.location.origin;
		let popup: Window | null;
		if (canKeepHandoffs() === false) {
			popup = openRemoteMoodleLoginPopup(origin);
		} else {
			const state = randomUUID();
			issued.add(state);
			popup = openRemoteMoodleLoginPopup(origin, remoteLoginUrl(origin, MOODLE_REMOTE_PATH, state));
			void openHandoff(state, undefined, Date.now());
		}
		if (popup === null) {
			authError = m.onboarding_error_elearning_no_window();
			stage = 'ready';
		}
		return popup;
	}

	let {
		onauthenticated,
		onerror,
		initialPopup = null,
		launch = launchOwn,
		accepts = (state) => issued.has(state)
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
		canKeepHandoffs();
		if (!activePopup) {
			prewarmRemoteMoodleBrowser();
		}

		const act = (action: SignInMessageAction, replyAck: (state?: string) => void) => {
			if (action.kind === 'take') {
				const { state } = action;
				replyAck(state);
				void takeTokens(state, Date.now()).then((tokens) => {
					if (tokens) completeTokens(tokens, () => {});
				});
			} else if (action.kind === 'tokens') {
				completeTokens(action.tokens, () => replyAck());
			} else if (action.kind === 'error') {
				handleRemoteError(action.message, () => replyAck(action.state));
			}
		};

		let bc: BroadcastChannel | null = null;
		if (typeof BroadcastChannel === 'function') {
			bc = new BroadcastChannel(MOODLE_AUTH_CHANNEL);
			channel = bc;
			bc.onmessage = (event: MessageEvent<unknown>) => {
				act(routeSignInMessage(event.data, accepts, false), (state) =>
					bc?.postMessage({ type: 'ack', state } satisfies MoodleAuthChannelMessage)
				);
			};
		}

		const onWindowMessage = (event: MessageEvent<unknown>) => {
			if (event.origin !== window.location.origin) return;
			const fromOwnPopup = event.source !== null && event.source === activePopup;
			act(routeSignInMessage(event.data, accepts, fromOwnPopup), (state) => {
				try {
					(event.source as Window | null)?.postMessage(
						{ type: 'ack', state } satisfies MoodleAuthChannelMessage,
						window.location.origin
					);
				} catch {
					// Ignore closed source window.
				}
			});
		};
		window.addEventListener('message', onWindowMessage);

		/* A sign-in that found this tab asleep left its tokens sealed: taken on coming back. */
		const claim = () => {
			if (handled || document.visibilityState === 'hidden') return;
			for (const state of issued) {
				void takeTokens(state, Date.now()).then((tokens) => {
					if (tokens) completeTokens(tokens, () => {});
				});
			}
		};
		window.addEventListener('focus', claim);
		document.addEventListener('visibilitychange', claim);

		if (activePopup) watchPopup(activePopup);

		return () => {
			window.removeEventListener('message', onWindowMessage);
			window.removeEventListener('focus', claim);
			document.removeEventListener('visibilitychange', claim);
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
