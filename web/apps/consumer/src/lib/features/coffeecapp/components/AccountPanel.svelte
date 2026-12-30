<!--
	The CoffeecApp account: who it is, whether its phone and email are verified (with the ways to
	verify or change them), the password, signing out, and deleting it.
-->
<script lang="ts">
	import IconKey from '~icons/ph/key';
	import IconPencil from '~icons/ph/pencil-simple';
	import IconSignOut from '~icons/ph/sign-out';
	import IconTrash from '~icons/ph/trash';
	import type { CoffeecAppUserInfo } from '@mybicocca/data-api/coffeecapp';
	import type { SessionScope } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import StatusChip from '#lib/ui/StatusChip.svelte';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { deleteAccount, resendEmailVerification } from '../api.ts';
	import { signOutCoffeecApp } from '../session.ts';
	import { describeAccountError, describeError } from '../errors.ts';
	import { displayName, parseBirthDate, parseSex } from '../model.ts';
	import { formatPhone } from '../phone.ts';
	import ChangePasswordDialog from './ChangePasswordDialog.svelte';
	import EditProfileDialog from './EditProfileDialog.svelte';
	import Panel from './Panel.svelte';
	import VerifyPhoneDialog from './VerifyPhoneDialog.svelte';

	interface Props {
		scope: SessionScope;
		info: CoffeecAppUserInfo;
		locale: string;
		/** The link has ended: only signing out of it is left to do. */
		ended: boolean;
	}

	let { scope, info, locale, ended }: Props = $props();

	let profileDialog = $state<EditProfileDialog>();
	let passwordDialog = $state<ChangePasswordDialog>();
	let phoneDialog = $state<VerifyPhoneDialog>();
	let signOutOpen = $state(false);
	let deleteOpen = $state(false);
	let resendingEmail = $state(false);

	const name = $derived(displayName(info));
	/** The stored number without the spaces some accounts keep, so `formatPhone` can group it. */
	const phone = $derived(info.phone?.replace(/[\s-]/g, '') || null);
	const birthDate = $derived(parseBirthDate(info.birthDate));
	const sex = $derived(parseSex(info.sex));

	const birthDateText = $derived(
		birthDate
			? new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
					new Date(`${birthDate}T00:00:00Z`)
				)
			: null
	);
	const sexText = $derived(
		sex === 'F'
			? m.coffeecapp_sex_female()
			: sex === 'M'
				? m.coffeecapp_sex_male()
				: sex === 'O'
					? m.coffeecapp_sex_other()
					: null
	);

	async function resendEmail() {
		resendingEmail = true;
		try {
			await resendEmailVerification(scope);
			toast.success(m.coffeecapp_email_verification_sent());
		} catch (error) {
			toast.show({ message: describeAccountError(error), tone: 'danger' });
		} finally {
			resendingEmail = false;
		}
	}
</script>

<Panel id="account" title={m.coffeecapp_account()} eyebrow>
	{#snippet actions()}
		{#if !ended}
			<IconButton
				icon={IconPencil}
				label={m.coffeecapp_edit_profile()}
				onclick={() => profileDialog?.show()}
			/>
		{/if}
	{/snippet}
	<p class="name">{name}</p>

	<dl class="facts">
		<div>
			<dt>{m.coffeecapp_phone()}</dt>
			<dd>
				<span class="value">{phone ? formatPhone(phone) : '—'}</span>
				{#if info.phone}
					<StatusChip
						size="sm"
						status={info.phoneVerified ? 'success' : 'warning'}
						label={info.phoneVerified ? m.coffeecapp_verified() : m.coffeecapp_not_verified()}
					/>
				{/if}
			</dd>
			{#if info.phone && !info.phoneVerified && !ended}
				<dd class="links">
					<Button variant="ghost" size="sm" onclick={() => phoneDialog?.show()}
						>{m.coffeecapp_verify_phone()}</Button
					>
				</dd>
			{/if}
		</div>
		<div>
			<dt>{m.coffeecapp_email()}</dt>
			<dd>
				<span class="value">{info.email ?? '—'}</span>
				{#if info.email}
					<StatusChip
						size="sm"
						status={info.emailVerified ? 'success' : 'warning'}
						label={info.emailVerified ? m.coffeecapp_verified() : m.coffeecapp_not_verified()}
					/>
				{/if}
			</dd>
			{#if info.email && !info.emailVerified && !ended}
				<dd class="links">
					<Button variant="ghost" size="sm" loading={resendingEmail} onclick={resendEmail}
						>{m.coffeecapp_resend_verification()}</Button
					>
				</dd>
			{/if}
		</div>
		{#if birthDateText}
			<div>
				<dt>{m.coffeecapp_birth_date()}</dt>
				<dd><span class="value">{birthDateText}</span></dd>
			</div>
		{/if}
		{#if sexText}
			<div>
				<dt>{m.coffeecapp_sex()}</dt>
				<dd><span class="value">{sexText}</span></dd>
			</div>
		{/if}
	</dl>

	<div class="actions">
		{#if !ended}
			<Button variant="outline" size="sm" icon={IconKey} onclick={() => passwordDialog?.show()}
				>{m.coffeecapp_change_password()}</Button
			>
		{/if}
		<Button variant="outline" size="sm" icon={IconSignOut} onclick={() => (signOutOpen = true)}
			>{m.coffeecapp_sign_out()}</Button
		>
	</div>
	{#if !ended}
		<div class="danger">
			<Button variant="ghost" size="sm" icon={IconTrash} onclick={() => (deleteOpen = true)}
				>{m.coffeecapp_delete_account()}</Button
			>
		</div>
	{/if}
</Panel>

<EditProfileDialog bind:this={profileDialog} {scope} {info} />
<ChangePasswordDialog bind:this={passwordDialog} {scope} />
<VerifyPhoneDialog bind:this={phoneDialog} {scope} current={phone} />

<ConfirmDialog
	open={signOutOpen}
	title={m.coffeecapp_sign_out_title()}
	message={m.coffeecapp_sign_out_message()}
	confirmLabel={m.coffeecapp_sign_out()}
	errorMessage={(error) => describeError(error)}
	onconfirm={async () => {
		await signOutCoffeecApp(scope);
		signOutOpen = false;
	}}
	oncancel={() => (signOutOpen = false)}
/>

<ConfirmDialog
	open={deleteOpen}
	title={m.coffeecapp_delete_account_title()}
	message={m.coffeecapp_delete_account_message()}
	confirmLabel={m.coffeecapp_delete_account_confirm()}
	tone="danger"
	errorMessage={(error) => describeAccountError(error, m.coffeecapp_delete_account_failed())}
	onconfirm={async () => {
		await deleteAccount(scope);
		deleteOpen = false;
		toast.success(m.coffeecapp_account_deleted());
	}}
	oncancel={() => (deleteOpen = false)}
/>

<style>
	.name {
		margin: 0;
		font: var(--type-title-s);
		overflow-wrap: anywhere;
	}

	.facts {
		display: grid;
		gap: var(--sp-3);
		margin: 0;
	}

	.facts > div {
		display: grid;
		gap: var(--sp-1);
	}

	dt {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	dd {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--sp-2);
		margin: 0;
	}

	.value {
		overflow-wrap: anywhere;
	}

	.links {
		gap: 0;
		margin-inline-start: calc(-1 * var(--sp-2));
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--sp-2);
		padding-block-start: var(--sp-3);
		border-block-start: 1px solid var(--hairline);
	}

	.danger {
		display: flex;
		margin-inline-start: calc(-1 * var(--sp-2));
	}

	.danger :global(button) {
		color: var(--danger);
	}
</style>
