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
		pinProgress,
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
	const dialogId = `${formId}-dialog`;

	const entries = $state(emptyEntries());
	let index = $state(0);
	let busy = $state(false);
	let error = $state<string>();
	let form = $state<HTMLFormElement>();

	const actions = {
		create: m.settings_pin_create_action,
		change: m.settings_pin_change_action,
		disable: m.settings_pin_disable_action
	};

	const steps = $derived(pinSteps(mode));
	const step = $derived(steps[index]);
	const last = $derived(index === steps.length - 1);

	/*
	 * The field is "PIN" on every step: Safari takes a lone password field labelled as a confirmation
	 * for a password being changed, and offers a strong one again. What the step asks is the dialog's
	 * title and instruction, which also describes the field, after where the step stands.
	 */
	function titleOf(step: PinStep): string {
		if (step === 'current')
			return mode === 'disable' ? m.settings_pin_disable_title() : m.settings_pin_current();
		if (step === 'next')
			return mode === 'change' ? m.settings_pin_new() : m.settings_pin_create_title();
		return mode === 'change' ? m.settings_pin_confirm_new_title() : m.settings_pin_confirm();
	}
	function instructionOf(step: PinStep): string {
		if (step === 'current')
			return mode === 'disable'
				? m.settings_pin_disable_description()
				: m.settings_pin_change_description();
		if (step === 'next')
			return mode === 'change'
				? m.settings_pin_new_description()
				: m.settings_pin_create_description();
		return m.settings_pin_confirm_description();
	}
	const description = $derived.by(() => {
		const progress = pinProgress(mode, index);
		const instruction = instructionOf(step);
		return progress ? `${m.settings_pin_step(progress)} ${instruction}` : instruction;
	});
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

	/**
	 * Shows the step at `to`, its field new in the page, and focuses it: its label and the step's
	 * instruction are read out. A message is read out as it appears, even the same one again.
	 */
	async function show(to: number, message?: string) {
		if (to === index && message !== undefined && message === error) {
			error = undefined;
			await tick();
		}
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
			await show(index, errors[wrong]());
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
	one before it gone from the page, and always labelled PIN: never a password to save or generate.
-->
<Dialog bind:open id={dialogId} title={titleOf(step)} {description} size="sm" dismissible={!busy}>
	<form bind:this={form} id={formId} class="form" onsubmit={submit} novalidate>
		{#key step}
			<PinField
				label={m.settings_pin_label()}
				describedby="{dialogId}-description"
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
