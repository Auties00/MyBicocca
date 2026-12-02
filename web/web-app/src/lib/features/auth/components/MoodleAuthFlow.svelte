<script lang="ts">
	import { onDestroy, onMount, untrack } from 'svelte';
	import IconArrowSquareOut from '~icons/ph/arrow-square-out';
	import IconBrowser from '~icons/ph/browser';
	import IconGlobe from '~icons/ph/globe';
	import {
		MOODLE_AUTH_CHANNEL,
		isMoodleProtocolHandlerConfirmed,
		openLocalMoodleLoginPopup,
		openRemoteMoodleLoginPopup,
		registerMoodleProtocolHandler,
		supportsLocalMoodleProtocolHandler,
		type MoodleAuthChannelMessage,
		type MoodleTokens
	} from '#lib/api/auth/moodleAuth.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Spinner from '#lib/ui/Spinner.svelte';

	interface Props {
		/** Called once Moodle mobile tokens arrive from either the local or remote sign-in tab. */
		onauthenticated: (tokens: MoodleTokens) => void | Promise<void>;
		/** Popup already opened synchronously inside the opener's click handler, if any. */
		initialPopup?: Window | null;
	}

	let { onauthenticated, initialPopup = null }: Props = $props();

	const localSupported = supportsLocalMoodleProtocolHandler();
	const confirmedBefore = localSupported && isMoodleProtocolHandlerConfirmed();
	const launchedOnOpen = untrack(() => initialPopup);

	let mode = $state<'local' | 'remote'>(localSupported ? 'local' : 'remote');
	let stage = $state<'setup' | 'ready' | 'waiting'>(
		launchedOnOpen ? 'waiting' : localSupported ? (confirmedBefore ? 'ready' : 'setup') : 'ready'
	);
	let popupClosedEarly = $state(false);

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
					// Brief grace window in case the browser closed the popup right as the callback finished.
					closeGraceTimer = setTimeout(() => {
						if (!handled && stage === 'waiting') popupClosedEarly = true;
					}, 500);
				}
			} catch {
				stopWatchingPopup();
			}
		}, 700);
	}

	function requestPermission(): void {
		registerMoodleProtocolHandler();
	}

	function launchLocal(): void {
		mode = 'local';
		registerMoodleProtocolHandler();
		popupClosedEarly = false;
		stage = 'waiting';
		const win = openLocalMoodleLoginPopup();
		watchPopup(win);
	}

	function launchRemote(): void {
		mode = 'remote';
		popupClosedEarly = false;
		stage = 'waiting';
		const win = openRemoteMoodleLoginPopup();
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

	onMount(() => {
		let bc: BroadcastChannel | null = null;
		if (typeof BroadcastChannel === 'function') {
			bc = new BroadcastChannel(MOODLE_AUTH_CHANNEL);
			channel = bc;
			bc.onmessage = (event: MessageEvent<unknown>) => {
				const msg = event.data as MoodleAuthChannelMessage | null;
				if (msg?.type !== 'tokens') return;
				completeTokens(msg.tokens, () =>
					bc?.postMessage({ type: 'ack' } satisfies MoodleAuthChannelMessage)
				);
			};
		}

		const onWindowMessage = (event: MessageEvent<unknown>) => {
			if (event.origin !== window.location.origin) return;
			const msg = event.data as MoodleAuthChannelMessage | null;
			if (msg?.type !== 'tokens') return;
			completeTokens(msg.tokens, () => {
				try {
					(event.source as Window | null)?.postMessage(
						{ type: 'ack' } satisfies MoodleAuthChannelMessage,
						window.location.origin
					);
				} catch {
					// Ignore closed source window.
				}
			});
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
			<Banner
				tone="warning"
				message={mode === 'local'
					? m.onboarding_elearning_local_closed_hint()
					: m.onboarding_elearning_remote_closed_hint()}
			/>
		{/if}

		<div class="actions">
			<Button
				variant="tonal"
				size="lg"
				full
				icon={IconArrowSquareOut}
				onclick={mode === 'local' ? launchLocal : launchRemote}
			>
				{m.onboarding_elearning_local_reopen_cta()}
			</Button>
			{#if mode === 'local'}
				<Button variant="ghost" full icon={IconGlobe} onclick={launchRemote}>
					{m.onboarding_elearning_use_remote()}
				</Button>
			{/if}
		</div>
	{:else}
		<div class="intro-row">
			<span class="icon-badge"><IconBrowser aria-hidden="true" /></span>
			<p class="intro-copy">{m.onboarding_elearning_local_intro()}</p>
		</div>

		{#if mode === 'local' && stage === 'setup'}
			<ol class="steps">
				<li>
					<span class="step-num" aria-hidden="true">1</span>
					<div class="step-copy">
						<span>{m.onboarding_elearning_local_step_allow()}</span>
						<button type="button" class="reprompt-link" onclick={requestPermission}>
							{m.onboarding_elearning_local_request_again()}
						</button>
					</div>
				</li>
				<li>
					<span class="step-num" aria-hidden="true">2</span>
					<span class="step-copy">{m.onboarding_elearning_local_step_signin()}</span>
				</li>
			</ol>
		{/if}

		<div class="actions">
			<Button
				variant="solid"
				size="lg"
				full
				icon={IconArrowSquareOut}
				onclick={mode === 'local' ? launchLocal : launchRemote}
			>
				{m.onboarding_elearning_local_open_cta()}
			</Button>
			{#if mode === 'local'}
				<Button variant="ghost" full icon={IconGlobe} onclick={launchRemote}>
					{m.onboarding_elearning_use_remote()}
				</Button>
			{/if}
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

	.steps {
		display: grid;
		gap: 12px;
		margin: 0;
		padding: 14px 16px;
		list-style: none;
		border-radius: var(--r-md);
		background: var(--surface-sunken);
		box-shadow: inset 0 0 0 1px var(--hairline);
	}

	.steps li {
		display: flex;
		align-items: flex-start;
		gap: 10px;
	}

	.step-num {
		display: grid;
		place-items: center;
		inline-size: 22px;
		block-size: 22px;
		flex-shrink: 0;
		margin-block-start: 1px;
		border-radius: var(--r-pill);
		background: var(--container);
		color: var(--accent-text);
		font: var(--type-label);
		font-weight: 650;
	}

	.step-copy {
		display: grid;
		gap: 4px;
		color: var(--text);
		font: var(--type-ui);
		font-weight: 400;
		text-wrap: pretty;
	}

	.reprompt-link {
		justify-self: start;
		padding: 0;
		color: var(--accent-text);
		font: var(--type-meta);
		font-weight: 550;
		text-align: start;
		cursor: pointer;
	}

	.reprompt-link:hover {
		text-decoration: underline;
		text-underline-offset: 3px;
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
