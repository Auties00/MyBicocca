<script lang="ts">
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import IconArrowSquareOut from '~icons/ph/arrow-square-out';
	import IconCheck from '~icons/ph/check';
	import {
		HANDOFF_SCHEME,
		HANDOFF_WINDOW,
		beginAttempt,
		launchUrl,
		readLink
	} from '#lib/api/auth/moodleHandoff.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import Overlay from '#lib/ui/Overlay.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { MoodleConnection } from '../moodleConnect.svelte.ts';
	import MoodleConnectProblem from './MoodleConnectProblem.svelte';

	/* The browser never says whether it was allowed: this only remembers that we asked. */
	const ASKED_KEY = 'mybicocca:moodle-handler-asked';

	const connection = new MoodleConnection();

	const accountId = $derived(session.active?.id);
	/* An expired password is asked first: two prompts never stack. */
	const reauth = $derived(
		session.events.some(
			(event) => event.type === 'reauth_required' && event.accountId === accountId
		)
	);
	const link = $derived(accountId === undefined ? undefined : session.moodleLinks[accountId]);
	const open = $derived((link === 'asked' || link === 'again') && !reauth);

	let allowed = $state(localStorage.getItem(ASKED_KEY) !== null);
	let waiting = $state(false);
	let manual = $state(false);
	let pasted = $state('');

	$effect(() => {
		if (!open) return;
		untrack(() => {
			connection.reset();
			waiting = false;
			manual = false;
			pasted = '';
		});
	});

	// Connected here or by the page the browser opened: say so once
	let announced = session.moodleConnected;
	$effect(() => {
		const connected = session.moodleConnected;
		if (connected === undefined || connected === announced) return;
		announced = connected;
		toast.show({
			message: m.auth_moodle_done(),
			description: connected.limited ? m.auth_moodle_done_limited() : undefined,
			tone: connected.limited ? 'warning' : 'success',
			duration: connected.limited ? 12_000 : 5000
		});
	});

	function allow() {
		try {
			navigator.registerProtocolHandler(
				HANDOFF_SCHEME,
				`${location.origin}${resolve('auth/moodle')}#%s`
			);
		} catch {
			// A browser that refuses still has the pasted link
			manual = true;
		}
		allowed = true;
		localStorage.setItem(ASKED_KEY, '1');
	}

	function signIn(confirmed: boolean) {
		if (accountId === undefined) return;
		connection.reset();
		const url = launchUrl(beginAttempt(accountId), { confirmed });
		window.open(url, HANDOFF_WINDOW, 'popup,width=520,height=720');
		waiting = true;
		if (confirmed) manual = true;
	}

	/* A whole link goes at once, as pasted; anything else waits for the button. */
	function typed() {
		if (readLink(pasted)) void connection.submit(pasted);
	}

	function submit(event: SubmitEvent) {
		event.preventDefault();
		void connection.submit(pasted);
	}

	function later() {
		if (accountId !== undefined) session.postponeMoodleLink(accountId);
	}
</script>

<Overlay {open} title={m.auth_moodle_title()} size="sm" onclose={later}>
	<div class="body">
		<p class="message">{m.auth_moodle_body()}</p>

		<ol class="steps">
			<li>
				<div class="step">
					<span class="name">{m.auth_moodle_allow_title()}</span>
					<span class="hint">{m.auth_moodle_allow_hint()}</span>
				</div>
				<Button
					variant={allowed ? 'ghost' : 'solid'}
					icon={allowed ? IconCheck : undefined}
					onclick={allow}
				>
					{m.auth_moodle_allow()}
				</Button>
			</li>
			<li>
				<div class="step">
					<span class="name">{m.auth_moodle_sign_in_title()}</span>
					<span class="hint" role="status">
						{waiting ? m.auth_moodle_waiting() : m.auth_moodle_sign_in_hint()}
					</span>
				</div>
				<Button
					variant={allowed ? 'solid' : 'tonal'}
					trailingIcon={IconArrowSquareOut}
					onclick={() => signIn(false)}
				>
					{m.auth_sign_in_button()}
				</Button>
			</li>
		</ol>

		<details bind:open={manual}>
			<summary>{m.auth_moodle_manual()}</summary>
			<div class="manual">
				<p class="hint">{m.auth_moodle_manual_body()}</p>
				<Button variant="outline" trailingIcon={IconArrowSquareOut} onclick={() => signIn(true)}>
					{m.auth_moodle_manual_open()}
				</Button>
				<form class="paste" novalidate onsubmit={submit}>
					<TextField
						label={m.auth_moodle_paste()}
						autocomplete="off"
						spellcheck="false"
						enterkeyhint="go"
						bind:value={pasted}
						oninput={typed}
					/>
					<Button type="submit" loading={connection.pending} disabled={pasted.trim() === ''}>
						{m.auth_moodle_connect()}
					</Button>
				</form>
			</div>
		</details>

		<MoodleConnectProblem {connection} />
	</div>

	{#snippet footer()}
		<Button variant="ghost" onclick={later}>{m.auth_reauth_later()}</Button>
	{/snippet}
</Overlay>

<style>
	.body {
		display: grid;
		gap: 16px;
	}

	.message,
	.hint {
		color: var(--text-muted);
		font: var(--type-ui);
		font-weight: 400;
		text-wrap: pretty;
	}

	.hint {
		font: var(--type-meta);
	}

	.steps {
		display: grid;
		gap: 8px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.steps li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 12px;
		border-radius: var(--r-md);
		background: var(--surface-sunken);
	}

	.steps li :global(.btn) {
		flex: none;
	}

	.step {
		display: grid;
		gap: 2px;
		min-inline-size: 0;
	}

	.name {
		font: var(--type-ui-strong);
	}

	summary {
		min-block-size: 32px;
		align-content: center;
		color: var(--text-muted);
		font: var(--type-ui);
		cursor: pointer;
	}

	.paste {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: end;
		gap: 8px;
	}

	.manual {
		display: grid;
		gap: 12px;
		padding-block-start: 8px;
	}
</style>
