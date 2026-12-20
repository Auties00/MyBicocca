<!-- Changes the CoffeecApp password; the new one must meet BitX's rules, shown as it is typed. -->
<script lang="ts">
	import type { SessionScope } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import PasswordField from '#lib/ui/PasswordField.svelte';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { changePassword } from '../api.ts';
	import { describeAccountError } from '../errors.ts';
	import { brokenPasswordRules } from '../model.ts';
	import PasswordRules from './PasswordRules.svelte';

	interface Props {
		scope: SessionScope;
	}

	let { scope }: Props = $props();

	const formId = $props.id();
	let open = $state(false);
	let oldPassword = $state('');
	let password = $state('');
	let confirm = $state('');
	let attempted = $state(false);
	let busy = $state(false);
	let failure = $state('');

	const strong = $derived(brokenPasswordRules(password).length === 0);
	const mismatch = $derived(confirm.length > 0 && confirm !== password);

	export function show() {
		oldPassword = '';
		password = '';
		confirm = '';
		attempted = false;
		failure = '';
		open = true;
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		attempted = true;
		if (busy || !oldPassword || !strong || password !== confirm) return;
		busy = true;
		failure = '';
		try {
			await changePassword(scope, oldPassword, password);
			open = false;
			toast.success(m.coffeecapp_password_changed());
		} catch (error) {
			failure = describeAccountError(error);
		} finally {
			busy = false;
		}
	}
</script>

<Dialog bind:open title={m.coffeecapp_change_password()} size="sm" dismissible={!busy}>
	<form id={formId} class="form" novalidate onsubmit={submit}>
		{#if failure}<Banner tone="danger" role="alert" message={failure} />{/if}
		<PasswordField
			label={m.coffeecapp_current_password()}
			autocomplete="current-password"
			bind:value={oldPassword}
			error={attempted && !oldPassword ? m.coffeecapp_password_required() : undefined}
			disabled={busy}
			data-autofocus
			required
		/>
		<div class="new">
			<PasswordField
				label={m.coffeecapp_new_password()}
				autocomplete="new-password"
				bind:value={password}
				error={attempted && !strong ? m.coffeecapp_password_weak() : undefined}
				aria-describedby="{formId}-rules"
				disabled={busy}
				required
			/>
			<PasswordRules {password} id="{formId}-rules" />
		</div>
		<PasswordField
			label={m.coffeecapp_confirm_password()}
			autocomplete="new-password"
			bind:value={confirm}
			error={mismatch ? m.coffeecapp_password_mismatch() : undefined}
			disabled={busy}
			required
		/>
	</form>
	{#snippet footer()}
		<Button variant="ghost" onclick={() => (open = false)} disabled={busy}
			>{m.coffeecapp_cancel()}</Button
		>
		<Button variant="solid" type="submit" form={formId} loading={busy}
			>{m.coffeecapp_change_password_submit()}</Button
		>
	{/snippet}
</Dialog>

<style>
	.form,
	.new {
		display: grid;
		gap: var(--sp-3);
	}

	.new {
		gap: var(--sp-2);
	}
</style>
