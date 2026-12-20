<script lang="ts">
	import { tick } from 'svelte';
	import { formatTime } from '#lib/format/dates.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import { appLock, type UnlockResult } from '../../lock/appLock.svelte.ts';
	import { PIN_MAX, PIN_MIN } from '../../lock/pin.ts';
	import PinField from './PinField.svelte';
	import {
		emptyEntries,
		pinSteps,
		returnTo,
		stepBack,
		stepError,
		type PinDialogMode,
		type PinStep,
		type PinStepError
	} from './pinSteps.ts';

	interface Props {
		open: boolean;
		mode: PinDialogMode;
	}

	let { open = $bindable(), mode }: Props = $props();

	const formId = $props.id();

	const entries = $state(emptyEntries());
	let index = $state(0);
	let busy = $state(false);
	let error = $state<string>();
	let form = $state<HTMLFormElement>();

	const titles = {
		create: m.settings_pin_create_title,
		change: m.settings_pin_change_title,
		disable: m.settings_pin_disable_title
	};
	const descriptions = {
		create: m.settings_pin_create_description,
		change: m.settings_pin_change_description,
		disable: m.settings_pin_disable_description
	};
	const actions = {
		create: m.settings_pin_create_action,
		change: m.settings_pin_change_action,
		disable: m.settings_pin_disable_action
	};

	const steps = $derived(pinSteps(mode));
	const step = $derived(steps[index]);
	const last = $derived(index === steps.length - 1);

	const labels: Record<PinStep, () => string> = {
		current: () => (mode === 'change' ? m.settings_pin_current() : m.settings_pin_label()),
		next: () => (mode === 'change' ? m.settings_pin_new() : m.settings_pin_label()),
		confirm: () => m.settings_pin_confirm()
	};
	const errors: Record<PinStepError, () => string> = {
		required: () => m.settings_pin_required(),
		invalid: () => m.settings_pin_invalid({ min: PIN_MIN, max: PIN_MAX }),
		mismatch: () => m.settings_pin_mismatch()
	};

	function refused(result: Extract<UnlockResult, { ok: false }>): string {
		if (result.waitUntil > Date.now()) {
			return m.settings_pin_wait({ time: formatTime(result.waitUntil) });
		}
		return result.attemptsLeft > 0
			? m.settings_pin_wrong_attempts({ count: result.attemptsLeft })
			: m.settings_pin_wrong();
	}

	/** The step's field: the only one in the form. */
	const field = () => form?.querySelector('input');

	/** Shows the step at `to`, its field new in the page, and focuses it: its label is read out. */
	async function show(to: number, message?: string) {
		index = to;
		error = message;
		await tick();
		field()?.focus();
	}

	function back() {
		if (busy || index === 0) return;
		void show(stepBack(mode, index, entries));
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		const wrong = stepError(step, entries);
		if (wrong) {
			error = errors[wrong]();
			field()?.focus();
			return;
		}
		if (!last) {
			await show(index + 1);
			return;
		}

		busy = true;
		try {
			const result =
				mode === 'create'
					? (await appLock.enable(entries.next), { ok: true as const })
					: mode === 'change'
						? await appLock.changePin(entries.current, entries.next)
						: await appLock.disable(entries.current);
			if (result.ok) {
				open = false;
			} else {
				// The current PIN was wrong: asked again from its step, the rest after it.
				await show(returnTo(mode, steps.indexOf('current'), entries), refused(result));
			}
		} finally {
			busy = false;
		}
	}
</script>

<!--
	Its fields start blank once: the opener creates one dialog per opening. One field at a time, the
	one before it gone from the page: each is a single PIN, never a password to save or generate.
-->
<Dialog
	bind:open
	title={titles[mode]()}
	description={descriptions[mode]()}
	size="sm"
	dismissible={!busy}
>
	<form bind:this={form} id={formId} class="form" onsubmit={submit} novalidate>
		{#key step}
			<PinField
				label={labels[step]()}
				bind:value={entries[step]}
				{error}
				description={step === 'next'
					? m.settings_pin_rules({ min: PIN_MIN, max: PIN_MAX })
					: undefined}
				autofocus
			/>
		{/key}
	</form>
	{#snippet footer()}
		<Button variant="ghost" disabled={busy} onclick={() => (open = false)}>{m.ui_cancel()}</Button>
		{#if index > 0}
			<Button variant="ghost" disabled={busy} onclick={back}>{m.ui_back()}</Button>
		{/if}
		<Button
			variant={mode === 'disable' ? 'danger' : 'solid'}
			type="submit"
			form={formId}
			loading={busy}
		>
			{last ? actions[mode]() : m.settings_pin_next()}
		</Button>
	{/snippet}
</Dialog>

<style>
	.form {
		display: grid;
		gap: var(--sp-4);
	}
</style>
