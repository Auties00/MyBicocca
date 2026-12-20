<script lang="ts">
	import { untrack } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { SessionScope } from '#lib/data/session.svelte.ts';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import PasswordField from '#lib/ui/PasswordField.svelte';
	import {
		canDeleteMensaAccount,
		requestMensaAccountDeletion,
		updateMensaEmail,
		updateMensaPassword,
		updateMensaProfile,
		type MensaAccount
	} from '../api.ts';

	interface Props {
		open: boolean;
		scope: SessionScope;
		account: MensaAccount;
		onupdated: (message: string) => void | Promise<void>;
		formatError: (err: unknown, fallback?: string) => string;
	}

	let { open = $bindable(false), scope, account, onupdated, formatError }: Props = $props();

	let name = $state('');
	let phone = $state('');
	let newEmail = $state('');
	let oldPassword = $state('');
	let newPassword = $state('');
	let repeatPassword = $state('');
	let busySection = $state<'profile' | 'email' | 'password' | 'delete' | null>(null);
	let feedbackError = $state('');
	let feedbackSuccess = $state('');
	let deletable = $state<boolean | null>(null);
	let deleteConfirmOpen = $state(false);

	let wasOpen = false;
	$effect(() => {
		if (!open) {
			wasOpen = false;
			return;
		}
		if (wasOpen) return;
		wasOpen = true;
		const current = untrack(() => ({ account, scope }));
		name = current.account.name;
		phone = current.account.phoneNumber ?? '';
		newEmail = current.account.email;
		oldPassword = '';
		newPassword = '';
		repeatPassword = '';
		feedbackError = '';
		feedbackSuccess = '';
		let live = true;
		deletable = null;
		void canDeleteMensaAccount(current.scope)
			.then((ok) => {
				if (live) deletable = ok;
			})
			.catch((error) => {
				if (live) {
					deletable = false;
					feedbackError = formatError(error);
				}
			});
		return () => {
			live = false;
		};
	});

	const passwordsMismatch = $derived(repeatPassword.length > 0 && newPassword !== repeatPassword);
	const emailUnchanged = $derived(
		newEmail.trim().toLowerCase() === account.email.trim().toLowerCase()
	);

	async function saveProfile(event: SubmitEvent) {
		event.preventDefault();
		if (!name.trim() || busySection) return;
		busySection = 'profile';
		feedbackError = '';
		feedbackSuccess = '';
		try {
			await updateMensaProfile(scope, name, phone);
			feedbackSuccess = m.mensa_account_updated();
			await onupdated(m.mensa_account_updated());
		} catch (error) {
			feedbackError = formatError(error);
		} finally {
			busySection = null;
		}
	}

	async function saveEmail(event: SubmitEvent) {
		event.preventDefault();
		if (!newEmail.trim() || emailUnchanged || busySection) return;
		busySection = 'email';
		feedbackError = '';
		feedbackSuccess = '';
		try {
			await updateMensaEmail(scope, newEmail);
			feedbackSuccess = m.mensa_email_updated();
			await onupdated(m.mensa_email_updated());
		} catch (error) {
			feedbackError = formatError(error);
		} finally {
			busySection = null;
		}
	}

	async function savePassword(event: SubmitEvent) {
		event.preventDefault();
		if (
			!oldPassword ||
			!newPassword ||
			passwordsMismatch ||
			newPassword !== repeatPassword ||
			busySection
		)
			return;
		busySection = 'password';
		feedbackError = '';
		feedbackSuccess = '';
		try {
			await updateMensaPassword(scope, oldPassword, newPassword, repeatPassword);
			oldPassword = '';
			newPassword = '';
			repeatPassword = '';
			feedbackSuccess = m.mensa_password_updated();
			await onupdated(m.mensa_password_updated());
		} catch (error) {
			feedbackError = formatError(error);
		} finally {
			busySection = null;
		}
	}

	async function confirmDeleteAccount() {
		busySection = 'delete';
		feedbackError = '';
		try {
			const msg = await requestMensaAccountDeletion(scope);
			feedbackSuccess = msg || m.mensa_delete_requested();
			await onupdated(m.mensa_delete_requested());
			open = false;
		} finally {
			busySection = null;
		}
	}
</script>

<Dialog
	bind:open
	title={m.mensa_manage_account()}
	description={account.email}
	size="md"
	dismissible={busySection === null}
>
	<div class="account-sections">
		{#if feedbackSuccess || feedbackError}
			<div class="sticky-feedback">
				{#if feedbackSuccess}
					<Banner
						tone="success"
						role="status"
						message={feedbackSuccess}
						ondismiss={() => (feedbackSuccess = '')}
					/>
				{/if}
				{#if feedbackError}
					<Banner
						tone="danger"
						role="alert"
						message={feedbackError}
						ondismiss={() => (feedbackError = '')}
					/>
				{/if}
			</div>
		{/if}

		<form class="account-section" onsubmit={saveProfile}>
			<h3>{m.mensa_profile_heading()}</h3>
			<label>
				<span>{m.mensa_profile_name()}</span>
				<input type="text" bind:value={name} required disabled={busySection !== null} />
			</label>
			<label>
				<span>{m.mensa_profile_phone()}</span>
				<input type="tel" bind:value={phone} disabled={busySection !== null} />
			</label>
			<Button
				variant="tonal"
				size="sm"
				type="submit"
				loading={busySection === 'profile'}
				disabled={busySection !== null || !name.trim()}
			>
				{m.mensa_save_account()}
			</Button>
		</form>

		<form class="account-section" onsubmit={saveEmail}>
			<h3>{m.mensa_email_heading()}</h3>
			<label>
				<span>{m.mensa_new_email()}</span>
				<input type="email" bind:value={newEmail} required disabled={busySection !== null} />
			</label>
			<Button
				variant="tonal"
				size="sm"
				type="submit"
				loading={busySection === 'email'}
				disabled={busySection !== null || !newEmail.trim() || emailUnchanged}
			>
				{m.mensa_save_email()}
			</Button>
		</form>

		<form class="account-section" onsubmit={savePassword}>
			<h3>{m.mensa_password_heading()}</h3>
			<PasswordField
				label={m.mensa_old_password()}
				bind:value={oldPassword}
				autocomplete="current-password"
				required
				disabled={busySection !== null}
			/>
			<PasswordField
				label={m.mensa_new_password()}
				bind:value={newPassword}
				autocomplete="new-password"
				required
				disabled={busySection !== null}
			/>
			<PasswordField
				label={m.mensa_repeat_password()}
				bind:value={repeatPassword}
				error={passwordsMismatch ? m.mensa_password_mismatch() : undefined}
				autocomplete="new-password"
				required
				disabled={busySection !== null}
			/>
			<Button
				variant="tonal"
				size="sm"
				type="submit"
				loading={busySection === 'password'}
				disabled={busySection !== null ||
					!oldPassword ||
					!newPassword ||
					newPassword !== repeatPassword}
			>
				{m.mensa_save_password()}
			</Button>
		</form>

		<div class="account-section danger-zone">
			<h3>{m.mensa_delete_heading()}</h3>
			<p class="muted">{deletable === false ? m.mensa_delete_blocked() : m.mensa_delete_hint()}</p>
			<Button
				variant="danger"
				size="sm"
				loading={busySection === 'delete'}
				disabled={busySection !== null || deletable !== true}
				onclick={() => (deleteConfirmOpen = true)}
			>
				{m.mensa_delete_action()}
			</Button>
		</div>
	</div>
	{#snippet footer()}
		<Button variant="outline" disabled={busySection !== null} onclick={() => (open = false)}>
			{m.ui_close()}
		</Button>
	{/snippet}
</Dialog>

<ConfirmDialog
	bind:open={deleteConfirmOpen}
	title={m.mensa_delete_heading()}
	message={m.mensa_delete_confirm()}
	confirmLabel={m.mensa_delete_action()}
	tone="danger"
	onconfirm={confirmDeleteAccount}
	errorMessage={(err) => formatError(err)}
/>

<style>
	.account-sections {
		display: grid;
		gap: var(--sp-4);
	}
	.sticky-feedback {
		position: sticky;
		top: 0;
		z-index: 2;
		display: grid;
		gap: var(--sp-2);
	}
	.account-section {
		display: grid;
		gap: var(--sp-3);
		padding-block-start: var(--sp-3);
		border-top: 1px solid var(--hairline);
	}
	.account-section:first-of-type {
		padding-block-start: 0;
		border-top: 0;
	}
	.account-section h3 {
		margin: 0;
		font: var(--type-title-s);
	}
	.account-section label {
		display: grid;
		gap: var(--sp-1);
		color: var(--text-muted);
		font: var(--type-meta);
	}
	.account-section input {
		inline-size: 100%;
		border: 1px solid var(--hairline-strong);
		border-radius: var(--r-md);
		padding: var(--sp-3);
		background: var(--surface);
		color: var(--text);
		font: var(--type-body);
	}
	.muted {
		margin: 0;
		color: var(--text-muted);
		font: var(--type-meta);
	}
</style>
