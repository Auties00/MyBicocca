<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import IconCheck from '~icons/ph/check-bold';
	import IconWarning from '~icons/ph/warning-circle';
	import { resolve } from '$app/paths';
	import type {
		ElearningErrorCode,
		MoodleAuthChannelMessage,
		MoodleTokens
	} from '#lib/api/auth/moodleAuth.ts';
	import MoodleRemoteBrowser from '#lib/features/auth/components/MoodleRemoteBrowser.svelte';
	import { handoffOpen, leaveFailure, leaveTokens } from '#lib/features/auth/moodleHandoffStore.ts';
	import { deliverToOpener, wakeTaker } from '#lib/features/auth/moodleSignInChannel.ts';
	import {
		acknowledges,
		failureAddress,
		finishSignIn,
		giveUpSignIn,
		MOODLE_TAKING_TIMEOUT_MS,
		readSignInQuery,
		type SignInOutcome
	} from '#lib/features/auth/moodleSignInProtocol.ts';
	import {
		backFromSignIn,
		leavingDocument,
		openedAnew
	} from '#lib/features/auth/signInDocument.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import Wordmark from '#lib/ui/Wordmark.svelte';

	type TabPhase = 'checking' | 'browsing' | 'closing' | 'delivered' | 'no_opener' | 'given_up';

	/*
	 * The one-time state this sign-in was opened with, the onboarding to go back to (checked) and
	 * whether it is this very tab: the tokens are sealed under the state, and the tab holding it is
	 * only woken (see `moodleHandoffStore.ts`). Nothing secret is in the address or kept here.
	 */
	const onboardingPath = resolve('login');
	const handoff = readSignInQuery(window.location.search, window.location.origin, onboardingPath);

	/* In this tab, no sign-in starts under a state that is used or gone: nobody could take its tokens. */
	let phase = $state<TabPhase>(handoff.sameTab ? 'checking' : 'browsing');
	onMount(async () => {
		const { state, returnPath, sameTab } = handoff;
		if (!sameTab) return;
		const open = state !== null && (await handoffOpen(state, Date.now()));
		if (leaving.signal.aborted || leavingDocument()) return;
		if (open) phase = 'browsing';
		else apply({ kind: openedAnew() ? 'return' : 'back', to: returnPath ?? onboardingPath });
	});
	const answers = (msg: MoodleAuthChannelMessage) =>
		msg.type === 'ack' && acknowledges(handoff.state, msg);

	/* A tab a script did not open refuses `window.close()`: past this, the page says it is done. */
	const CLOSE_GRACE_MS = 200;
	/* `history.back()` has left the page by then; if not, the address takes it back. */
	const BACK_GRACE_MS = 1_500;
	/*
	 * A failure is only told: without an answer nothing is lost, as the onboarding this page goes
	 * back to shows it. So the wait for one is short.
	 */
	const FAILURE_ANSWER_MS = 350;
	/* The same for a sign-in given up: a tab asleep hears of it once it wakes. */
	const GIVEN_UP_ANSWER_MS = 350;
	const FAILURE_CLOSE_GRACE_MS = 150;

	/* Stops waiting for answers as the page goes. */
	const leaving = new AbortController();
	let graceTimer: ReturnType<typeof setTimeout> | undefined;
	let endBack = () => {};

	const tell = (payload: MoodleAuthChannelMessage, timeoutMs: number, openerOnly = false) =>
		deliverToOpener(payload, answers, { timeoutMs, openerOnly, signal: leaving.signal });

	function apply(outcome: SignInOutcome): void {
		switch (outcome.kind) {
			case 'close':
				window.close();
				graceTimer = setTimeout(() => (phase = 'delivered'), CLOSE_GRACE_MS);
				break;
			case 'return':
				/* In place of this page: Back never comes to a sign-in already used. */
				window.location.replace(outcome.to);
				break;
			case 'back':
				/* To the entry it came from, the onboarding's own; the address should that fail. */
				endBack = backFromSignIn(outcome.to, BACK_GRACE_MS);
				break;
			case 'no_opener':
			case 'given_up':
				phase = outcome.kind;
				break;
			default:
				outcome satisfies never;
		}
	}

	function handleAuthenticated(tokens: MoodleTokens): void {
		phase = 'closing';
		void finishSignIn(tokens, handoff, {
			leave: (state, sealed) => leaveTokens(state, sealed, Date.now()),
			/*
			 * Once the tab holding the state says it is taking the tokens, they are as good as delivered:
			 * this tab says so and may be closed, while it waits for that tab to have taken them.
			 */
			acknowledged: (state, ms) =>
				wakeTaker(state, {
					timeoutMs: ms,
					takingMs: MOODLE_TAKING_TIMEOUT_MS,
					onTaking: () => (phase = 'delivered'),
					signal: leaving.signal
				}),
			/* No state kept: the tokens go to the window that opened this one, never the channel. */
			toOpener: (sealed, state, ms) =>
				tell({ type: 'tokens', tokens: sealed, ...(state ? { state } : {}) }, ms, true)
		}).then(apply);
	}

	function handleError(_message: string, code: ElearningErrorCode): void {
		phase = 'closing';
		/*
		 * Told, and shown back on the onboarding it came from (which puts its progress back), by a
		 * code, never the sign-in's text: an address or a message could carry text from anyone.
		 */
		const failed = failureAddress(handoff, onboardingPath, code);
		const { state } = handoff;
		if (handoff.sameTab && handoff.returnPath !== null && state !== null) {
			void leaveFailure(state, code, Date.now()).then((noted) =>
				noted ? apply({ kind: 'back', to: failed }) : window.location.replace(failed)
			);
			return;
		}
		void tell({ type: 'error', code, ...(state ? { state } : {}) }, FAILURE_ANSWER_MS).then(() => {
			window.close();
			graceTimer = setTimeout(() => window.location.replace(failed), FAILURE_CLOSE_GRACE_MS);
		});
	}

	function openerOpen(): boolean {
		try {
			const opener = window.opener as Window | null;
			return opener !== null && !opener.closed;
		} catch {
			return false;
		}
	}

	/* Without signing in: not a failure, and never while the tokens are on their way. */
	function handleGiveUp(): void {
		if (phase !== 'browsing') return;
		phase = 'closing';
		const { state } = handoff;
		void giveUpSignIn(handoff, resolve('calendar'), {
			told: () => tell({ type: 'given_up', ...(state ? { state } : {}) }, GIVEN_UP_ANSWER_MS),
			openerOpen,
			close: () =>
				new Promise((stillHere) => {
					window.close();
					graceTimer = setTimeout(stillHere, CLOSE_GRACE_MS);
				})
		}).then((outcome) => {
			if (!leaving.signal.aborted) apply(outcome);
		});
	}

	onDestroy(() => {
		leaving.abort();
		clearTimeout(graceTimer);
		endBack();
	});
</script>

<svelte:head>
	<title>{m.onboarding_elearning_modal_title()} · {m.app_name()}</title>
</svelte:head>

{#if phase === 'browsing'}
	<main id="main" class="remote-tab" data-page-fill="viewport">
		<MoodleRemoteBrowser
			onauthenticated={handleAuthenticated}
			onerror={handleError}
			ongiveup={handleGiveUp}
		/>
	</main>
{:else if phase === 'closing' || phase === 'checking'}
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
				<p>
					{phase === 'given_up'
						? m.onboarding_elearning_given_up_body()
						: m.onboarding_elearning_undelivered_body()}
				</p>
				<Button
					variant="solid"
					href={phase === 'given_up' ? resolve('calendar') : resolve('login')}
					data-sveltekit-reload
				>
					{m.auth_back_to_app()}
				</Button>
			{/if}
		</div>
	</main>
{/if}

<style>
	.remote-tab {
		inline-size: 100%;
		block-size: var(--vv-page-height, 100dvh);
		overflow: hidden;
		background: #fff;
	}

	.callback-page {
		display: grid;
		place-items: center;
		min-block-size: var(--vv-page-height, 100dvh);
		padding: calc(24px + var(--safe-top)) calc(var(--gutter) + var(--safe-right))
			calc(24px + var(--safe-bottom) + var(--chrome-bottom)) calc(var(--gutter) + var(--safe-left));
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
