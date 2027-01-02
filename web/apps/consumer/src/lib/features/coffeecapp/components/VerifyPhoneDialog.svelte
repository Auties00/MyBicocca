<!--
	Verifying the account's current phone number with the code BitX texts to it. Changing the number
	isn't offered on the web: BitX guards that with a reCAPTCHA the student's browser can't solve.
-->
<script lang="ts">
	import IconPassword from '~icons/ph/password';
	import type { SessionScope } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { resendPhoneVerification, verifyPhoneCode } from '../api.ts';
	import { invalidateAccount } from '../session.ts';
	import { describeAccountError } from '../errors.ts';
	import { formatPhone } from '../phone.ts';

	interface Props {
		scope: SessionScope;
		current: string | null;
	}

	let { scope, current }: Props = $props();

	const formId = $props.id();
	let open = $state(false);
	let code = $state('');
	let attempted = $state(false);
	let busy = $state(false);
	let resending = $state(false);
	let failure = $state('');
	let codeInput = $state<HTMLInputElement>();

	export function show() {
		code = '';
		attempted = false;
		failure = '';
		open = true;
	}

	function submit(event: SubmitEvent) {
		event.preventDefault();
		attempted = true;
		failure = '';
		if (!busy && code.trim()) void verify();
	}

	async function verify() {
		busy = true;
		try {
			await verifyPhoneCode(scope, code);
			open = false;
			toast.success(m.coffeecapp_phone_verified());
			invalidateAccount(scope);
		} catch (error) {
			failure = describeAccountError(error, m.coffeecapp_phone_code_invalid());
			codeInput?.select();
		} finally {
			busy = false;
		}
	}

	async function resend() {
		resending = true;
		failure = '';
		try {
			await resendPhoneVerification(scope);
			toast.success(m.coffeecapp_phone_code_sent());
		} catch (error) {
			failure = describeAccountError(error);
		} finally {
			resending = false;
		}
	}
</script>

<Dialog
	bind:open
	title={m.coffeecapp_verify_phone()}
	description={m.coffeecapp_phone_code_body({ phone: current ? formatPhone(current) : '' })}
	size="sm"
	dismissible={!busy}
>
	<form id={formId} class="form" novalidate onsubmit={submit}>
		{#if failure}<Banner tone="danger" role="alert" message={failure} />{/if}
		<TextField
			label={m.coffeecapp_phone_code()}
			icon={IconPassword}
			inputmode="numeric"
			autocomplete="one-time-code"
			bind:value={code}
			bind:input={codeInput}
			error={attempted && !code.trim() ? m.coffeecapp_phone_code_required() : undefined}
			disabled={busy}
			data-autofocus
			required
		/>
		<div class="resend">
			<span>{m.coffeecapp_phone_code_missing()}</span>
			<Button variant="ghost" size="sm" loading={resending} disabled={busy} onclick={resend}
				>{m.coffeecapp_resend()}</Button
			>
		</div>
	</form>
	{#snippet footer()}
		<Button variant="ghost" onclick={() => (open = false)} disabled={busy}
			>{m.coffeecapp_later()}</Button
		>
		<Button variant="solid" type="submit" form={formId} loading={busy}
			>{m.coffeecapp_verify()}</Button
		>
	{/snippet}
</Dialog>

<style>
	.form {
		display: grid;
		gap: var(--sp-3);
	}

	.resend {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--sp-2);
		color: var(--text-muted);
		font: var(--type-meta);
	}
</style>
