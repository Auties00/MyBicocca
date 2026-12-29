<script lang="ts">
	import { onDestroy, onMount, untrack } from 'svelte';
	import { v4 as randomUUID } from 'uuid';
	import IconArrowSquareOut from '~icons/ph/arrow-square-out';
	import IconBrowser from '~icons/ph/browser';
	import {
		MOODLE_REMOTE_PATH,
		openRemoteMoodleLoginPopup,
		prewarmRemoteMoodleBrowser,
		type ElearningErrorCode,
		type MoodleTokens
	} from '#lib/api/auth/moodleAuth.ts';
	import { canKeepHandoffs, openHandoff, takeTokens } from '../moodleHandoffStore.ts';
	import {
		listenForSignIn,
		onReturnToTab,
		sayLeft,
		type SignInAnswer
	} from '../moodleSignInChannel.ts';
	import {
		afterTaking,
		onePerKey,
		remoteLoginUrl,
		type SignInMessageAction
	} from '../moodleSignInProtocol.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Spinner from '#lib/ui/Spinner.svelte';

	interface Props {
		/** Called once Moodle mobile tokens arrive from the remote sign-in tab. */
		onauthenticated: (tokens: MoodleTokens) => void | Promise<void>;
		/** Called, by its code, when the sign-in fails or its tokens can't be taken. */
		onerror?: (code: ElearningErrorCode | 'unknown') => void;
		/** Called when the student left the sign-in without signing in; by default it can be opened again here. */
		ongivenup?: () => void;
		/** Says how the sign-in works; left out where the window around it already does. */
		intro?: boolean;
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
	 * Opens the sign-in under a new state, kept before the tokens can come (see `moodleHandoffStore.ts`);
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
			authError = 'no_window';
			stage = 'ready';
		}
		return popup;
	}

	let {
		onauthenticated,
		onerror,
		ongivenup,
		intro = true,
		initialPopup = null,
		launch = launchOwn,
		accepts = (state) => issued.has(state)
	}: Props = $props();

	const launchedOnOpen = untrack(() => initialPopup);

	let stage = $state<'ready' | 'waiting'>(launchedOnOpen ? 'waiting' : 'ready');
	let popupClosedEarly = $state(false);
	let authError = $state<ElearningErrorCode | 'unknown' | null>(null);

	let activePopup: Window | null = launchedOnOpen;
	let closePollTimer: ReturnType<typeof setInterval> | undefined;
	let closeGraceTimer: ReturnType<typeof setTimeout> | undefined;
	let handled = false;
	/* A sign-in of this flow was given up while the window opened last still stood. */
	let leftOne = false;
	/* This tab has the sign-in: a sign-in tab asking again is answered, so it never says it was lost. */
	let delivered = false;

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
						if (handled || stage !== 'waiting') return;
						if (leftOne) giveUp();
						else popupClosedEarly = true;
					}, 500);
				}
			} catch {
				stopWatchingPopup();
			}
		}, 700);
	}

	function popupOpen(): boolean {
		try {
			return activePopup !== null && !activePopup.closed;
		} catch {
			return false;
		}
	}

	/* Nothing failed: no message, and the sign-in may be opened again. */
	function giveUp(): void {
		stopWatchingPopup();
		try {
			activePopup?.close();
		} catch {
			// Ignore cross-origin close restrictions.
		}
		activePopup = null;
		leftOne = false;
		popupClosedEarly = false;
		if (ongivenup) ongivenup();
		else stage = 'ready';
	}

	function launchRemote(): void {
		leftOne = false;
		popupClosedEarly = false;
		authError = null;
		stage = 'waiting';
		const win = launch();
		watchPopup(win);
	}

	function completeTokens(tokens: MoodleTokens, replyAck: () => void): void {
		if (handled) {
			if (delivered) replyAck();
			return;
		}
		handled = true;
		delivered = true;
		stopWatchingPopup();
		replyAck();
		try {
			activePopup?.close();
		} catch {
			// Ignore cross-origin close restrictions.
		}
		void onauthenticated(tokens);
	}

	function handleRemoteError(code: ElearningErrorCode | 'unknown', replyAck: () => void): void {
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
			onerror(code);
		} else {
			authError = code;
			stage = 'ready';
		}
	}

	onMount(() => {
		canKeepHandoffs();
		if (!activePopup) {
			prewarmRemoteMoodleBrowser();
		}

		/*
		 * The tokens sealed under a state this flow opened, if they are still there. The sign-in is
		 * answered only once they are taken: it closes on the answer, as if delivered, and without
		 * one it goes back to the onboarding or says they were not. A read that fails is the
		 * sign-in failing, here as much as anywhere: its tab is closed, not left to say it worked.
		 */
		/* The states whose sign-in was told `taking` and not yet answered: told `left` if the page goes. */
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping nothing renders
		const taking = new Set<string>();
		/*
		 * One taking per state at a time: the tab coming back and the sign-in's `ready` (by its channel
		 * and by its window) each ask for it, and a second taking beside the first would find nothing
		 * left and say `left` while the first has the tokens. A later ask is answered by the first's end.
		 */
		const oneTaking = onePerKey<'complete' | 'ack' | 'left'>();
		const take = (state: string, reply = () => {}) =>
			void oneTaking(state, () =>
				takeTokens(state, Date.now()).then((tokens) => {
					const next = afterTaking(tokens, delivered);
					// A sign-in told `taking` and not to be answered stops waiting at once.
					if (next === 'left' && taking.has(state)) sayLeft([state]);
					if (tokens === 'failed') handleRemoteError('signin_failed', () => {});
					else if (next === 'complete') completeTokens(tokens as MoodleTokens, reply);
					else if (next === 'ack') reply();
					return next;
				})
			).then(({ joined, result }) => {
				// As completeTokens does: only a tab that has the sign-in says it has it.
				if (joined && result !== 'left' && delivered) reply();
				if (!joined) taking.delete(state);
			});

		const act = (action: SignInMessageAction, reply: (answer?: SignInAnswer) => void) => {
			switch (action.kind) {
				case 'take':
					/*
					 * Said at once, before the storage work, which a tab just back from the background may
					 * take seconds over: the sign-in then waits for the answer instead of opening the app in
					 * its own tab.
					 */
					if (!handled) {
						taking.add(action.state);
						reply('taking');
					}
					take(action.state, () => reply());
					break;
				case 'tokens':
					completeTokens(action.tokens, reply);
					break;
				case 'error':
					handleRemoteError(action.code, reply);
					break;
				case 'given_up':
					reply();
					if (handled || taking.size > 0 || stage !== 'waiting') break;
					// An earlier sign-in, or this one heard on the channel first: the window decides.
					if (!action.own && popupOpen()) leftOne = true;
					else giveUp();
					break;
				case 'ignore':
					break;
				default:
					action satisfies never;
			}
		};
		const stopListening = listenForSignIn({
			accepts: (state) => accepts(state),
			ownPopup: () => activePopup,
			onAction: act
		});

		/* A sign-in that found this tab asleep left its tokens sealed: taken on coming back. */
		const stopWatching = onReturnToTab(() => {
			if (handled) return;
			for (const state of issued) take(state);
		});

		if (activePopup) watchPopup(activePopup);

		/* Going with a sign-in told `taking` and not answered: it stops waiting and takes them itself. */
		const leaving = () => {
			if (taking.size) sayLeft(taking);
		};
		window.addEventListener('pagehide', leaving);

		return () => {
			window.removeEventListener('pagehide', leaving);
			stopListening();
			stopWatching();
		};
	});

	onDestroy(stopWatchingPopup);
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
		{#if intro}
			<div class="intro-row">
				<span class="icon-badge"><IconBrowser aria-hidden="true" /></span>
				<p class="intro-copy">{m.onboarding_elearning_body()}</p>
			</div>
		{/if}

		{#if authError}
			<Banner
				tone="danger"
				role="alert"
				message={authError === 'no_window'
					? m.onboarding_error_elearning_no_window()
					: authError === 'no_private_token'
						? m.onboarding_error_elearning_incomplete()
						: m.onboarding_error_elearning_unknown()}
			/>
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
