<!--
	Name, date of birth and gender. BitX clears whatever is sent empty, so the form starts from the
	saved values and sends all three.
-->
<script lang="ts">
	import type { CoffeecAppUserInfo } from '@mybicocca/data-api/coffeecapp';
	import type { SessionScope } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import Select from '#lib/ui/Select.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { updateProfile } from '../api.ts';
	import { invalidateAccount } from '../session.ts';
	import { describeAccountError } from '../errors.ts';
	import { parseBirthDate, parseSex, profileName, type CoffeecAppSex } from '../model.ts';

	interface Props {
		scope: SessionScope;
		info: CoffeecAppUserInfo;
	}

	let { scope, info }: Props = $props();

	const formId = $props.id();
	const today = new Date().toISOString().slice(0, 10);
	let open = $state(false);
	let name = $state('');
	let birthDate = $state('');
	let sex = $state<CoffeecAppSex | ''>('');
	let attempted = $state(false);
	let busy = $state(false);
	let failure = $state('');

	export function show() {
		name = profileName(info);
		birthDate = parseBirthDate(info.birthDate) ?? '';
		sex = parseSex(info.sex) ?? '';
		failure = '';
		attempted = false;
		open = true;
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		attempted = true;
		if (busy || !name.trim()) return;
		busy = true;
		failure = '';
		try {
			await updateProfile(scope, { name, birthDate: birthDate || null, sex: sex || null });
			open = false;
			toast.success(m.coffeecapp_saved());
			invalidateAccount(scope);
		} catch (error) {
			failure = describeAccountError(error);
		} finally {
			busy = false;
		}
	}
</script>

<Dialog bind:open title={m.coffeecapp_edit_profile()} size="sm" dismissible={!busy}>
	<form id={formId} class="form" novalidate onsubmit={submit}>
		{#if failure}<Banner tone="danger" role="alert" message={failure} />{/if}
		<TextField
			label={m.coffeecapp_name()}
			autocomplete="name"
			bind:value={name}
			error={attempted && !name.trim() ? m.coffeecapp_name_required() : undefined}
			disabled={busy}
			data-autofocus
			required
		/>
		<TextField
			label={m.coffeecapp_birth_date()}
			type="date"
			max={today}
			min="1900-01-01"
			autocomplete="bday"
			bind:value={birthDate}
			disabled={busy}
			optional
		/>
		<Select
			label={m.coffeecapp_sex()}
			bind:value={sex}
			disabled={busy}
			optional
			options={[
				{ value: '', label: m.coffeecapp_sex_none() },
				{ value: 'F', label: m.coffeecapp_sex_female() },
				{ value: 'M', label: m.coffeecapp_sex_male() },
				{ value: 'O', label: m.coffeecapp_sex_other() }
			]}
		/>
	</form>
	{#snippet footer()}
		<Button variant="ghost" onclick={() => (open = false)} disabled={busy}
			>{m.coffeecapp_cancel()}</Button
		>
		<Button variant="solid" type="submit" form={formId} loading={busy}>{m.coffeecapp_save()}</Button
		>
	{/snippet}
</Dialog>

<style>
	.form {
		display: grid;
		gap: var(--sp-3);
	}
</style>
