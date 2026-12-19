<script lang="ts">
	import IconLockKey from '~icons/ph/lock-key';
	import { m } from '#lib/paraglide/messages.js';
	import TextField from '#lib/ui/TextField.svelte';
	import { PIN_MAX } from '../../lock/pin.ts';

	/*
	 * Two password fields, the PIN and its confirmation, read to Safari as a new account: it covered the
	 * dialog offering a strong password. A text field masked like one is no password to any manager.
	 * Where nothing can mask it, it stays a password field.
	 */
	const masked = typeof CSS !== 'undefined' && CSS.supports('-webkit-text-security', 'disc');

	interface Props {
		label: string;
		value: string;
		description?: string;
		error?: string;
		/** Takes the focus when its dialog opens. */
		autofocus?: boolean;
		input?: HTMLInputElement;
	}

	let {
		label,
		value = $bindable(''),
		description,
		error,
		autofocus = false,
		input = $bindable()
	}: Props = $props();
</script>

<!--
	Digits only, hidden as typed, and kept out of the browser's password manager: a one-time code is
	never saved or suggested.
-->
<TextField
	{label}
	bind:value
	bind:input
	{description}
	{error}
	icon={IconLockKey}
	type={masked ? 'text' : 'password'}
	style={masked ? '-webkit-text-security: disc' : undefined}
	inputmode="numeric"
	pattern="[0-9]*"
	maxlength={PIN_MAX}
	autocomplete="one-time-code"
	data-1p-ignore
	data-lpignore="true"
	spellcheck={false}
	placeholder={m.settings_pin_placeholder()}
	data-autofocus={autofocus || undefined}
	oninput={(event) => {
		const digits = event.currentTarget.value.replace(/\D/g, '');
		if (digits !== event.currentTarget.value) value = digits;
	}}
/>
