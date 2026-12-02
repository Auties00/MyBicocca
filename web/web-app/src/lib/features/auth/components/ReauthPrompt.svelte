<script lang="ts">
	import IconWifiSlash from '~icons/ph/wifi-slash';
	import { personName } from '#lib/format/names.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Checkbox from '#lib/ui/Checkbox.svelte';
	import Overlay from '#lib/ui/Overlay.svelte';
	import PasswordField from '#lib/ui/PasswordField.svelte';
	import Spinner from '#lib/ui/Spinner.svelte';
	import { supportsLocalMoodleProtocolHandler } from '#lib/api/auth/moodleAuth.ts';
	import { Reauth } from '../reauth.svelte.ts';
	import ForgotPassword from './ForgotPassword.svelte';
	import MoodleAuthFlow from './MoodleAuthFlow.svelte';

	const id = $props.id();
	const reauth = new Reauth();
	const finePointer = matchMedia('(pointer: fine)').matches;

	let online = $state(navigator.onLine);
	let moodleAuthMode = $state<'local' | 'remote'>(
		supportsLocalMoodleProtocolHandler() ? 'local' : 'remote'
	);

	$effect(() => {
		if (reauth.account === undefined) {
			moodleAuthMode = supportsLocalMoodleProtocolHandler() ? 'local' : 'remote';
		}
	});

	const account = $derived(reauth.shown);
	const name = $derived.by(() => {
		const raw = account?.displayName ?? '';
		return raw === raw.toLocaleUpperCase('it') ? personName(raw) : raw;
	});

	const failureMessage = $derived.by(() => {
		switch (reauth.failure) {
			case 'no_connection':
				return m.common_error_offline();
			case 'timeout':
				return m.auth_error_timeout();
			case 'unknown':
				return m.onboarding_error_esse3_unknown();
			default:
				return undefined;
		}
	});

	async function submit(event?: SubmitEvent) {
		event?.preventDefault();
		await reauth.submit();
		if (reauth.failure === 'bad_credentials') {
			const input = document.getElementById(`${id}-password`);
			if (input instanceof HTMLInputElement) {
				input.focus();
				input.select();
			}
		}
	}
</script>

<svelte:window bind:online ononline={reauth.reconnected} />

<Overlay
	open={reauth.account !== undefined}
	title={m.auth_reauth_title()}
	size={reauth.isMoodle && moodleAuthMode === 'remote' ? 'xl' : 'sm'}
	dismissible={!reauth.pending}
	onclose={reauth.later}
>
	{#if account}
		<div class="body">
			<div class="who">
				<Avatar {name} size={44} />
				<div class="identity">
					<span class="name">{name}</span>
					<span class="email">{account.username}</span>
				</div>
			</div>

			{#if reauth.isMoodle}
				<p class="message">{m.auth_reauth_moodle_body()}</p>
				{#if reauth.pending}
					<div class="moodle-loading" role="status">
						<Spinner size={24} />
						<span>{m.onboarding_elearning_completing()}</span>
					</div>
				{:else if online}
					<MoodleAuthFlow
						onmodechange={(mode) => (moodleAuthMode = mode)}
						onauthenticated={reauth.completeMoodle}
					/>
				{:else}
					<Banner
						tone="warning"
						icon={IconWifiSlash}
						message={m.common_error_offline()}
						role="status"
					/>
				{/if}
			{:else}
				<p class="message">{m.auth_reauth_body()}</p>

				<form id="{id}-form" class="form" novalidate onsubmit={submit}>
					<input
						class="sr-only"
						type="email"
						name="username"
						autocomplete="username"
						value={account.username}
						readonly
						tabindex="-1"
						aria-hidden="true"
					/>
					<div class="password">
						<PasswordField
							id="{id}-password"
							label={m.common_password()}
							name="password"
							enterkeyhint="go"
							readonly={reauth.pending}
							data-autofocus={finePointer || undefined}
							error={reauth.failure === 'bad_credentials'
								? m.auth_error_bad_credentials()
								: undefined}
							bind:value={reauth.password}
							oninput={reauth.edited}
						/>
						<ForgotPassword />
					</div>
					<Checkbox
						bind:checked={reauth.remember}
						label={m.onboarding_esse3_remember()}
						disabled={reauth.pending}
					/>
					{#if !online}
						<Banner
							tone="warning"
							icon={IconWifiSlash}
							message={m.common_error_offline()}
							role="status"
						/>
					{:else if failureMessage}
						<Banner tone="danger" message={failureMessage} role="alert" />
					{/if}
				</form>
			{/if}
		</div>
	{/if}

	{#snippet footer()}
		<Button variant="ghost" disabled={reauth.pending} onclick={reauth.later}>
			{m.auth_reauth_later()}
		</Button>
		{#if !reauth.isMoodle}
			<Button
				type="submit"
				form="{id}-form"
				variant="solid"
				loading={reauth.pending}
				disabled={!online || (!reauth.pending && !reauth.canSubmit)}
			>
				{m.auth_sign_in_button()}
			</Button>
		{/if}
	{/snippet}
</Overlay>

<style>
	.body {
		display: grid;
		gap: 16px;
	}

	.who {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 12px;
		border-radius: var(--r-md);
		background: var(--surface-sunken);
	}

	.identity {
		display: grid;
		min-inline-size: 0;
	}

	.name {
		font: var(--type-ui-strong);
	}

	.email {
		overflow: hidden;
		color: var(--text-muted);
		font: var(--type-meta);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.message {
		margin: 0;
		color: var(--text-muted);
		font: var(--type-ui);
		font-weight: 400;
		text-wrap: pretty;
	}

	.moodle-loading {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 10px;
		padding: 32px 12px;
		color: var(--text-muted);
	}

	.form {
		display: grid;
		gap: 16px;
	}

	.password {
		display: grid;
		gap: 10px;
	}
</style>
