<!-- Signed out: sign in with the CoffeecApp phone number. Creating an account and resetting a
     password live in the CoffeecApp app, which can show the reCAPTCHA a browser can't. -->
<script lang="ts">
	import IconCoffee from '~icons/ph/coffee-duotone';
	import { toDataError } from '#lib/data/errors.ts';
	import type { SessionScope } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import PasswordField from '#lib/ui/PasswordField.svelte';
	import { signInCoffeecApp } from '../session.ts';
	import { ITALY } from '../phone.ts';
	import { describeError } from '../errors.ts';
	import { normalizePhone } from '../phone.ts';
	import PhoneField from './PhoneField.svelte';

	interface Props {
		scope: SessionScope;
		/** Why a linked account is asked to sign in again. */
		reason?: string;
		/** Signed in: the account is read next. */
		onlinked?: () => void;
	}

	let { scope, reason, onlinked }: Props = $props();

	let phone = $state('');
	let region = $state(ITALY.iso);
	let password = $state('');
	let signingIn = $state(false);
	let attempted = $state(false);
	let failure = $state('');

	const e164 = $derived(normalizePhone(phone, region));

	async function signIn(event: SubmitEvent) {
		event.preventDefault();
		attempted = true;
		if (signingIn || !e164 || !password) return;
		signingIn = true;
		failure = '';
		try {
			await signInCoffeecApp(scope, e164, password);
			// The form stands until the account is read: its emptied field is no mistake.
			attempted = false;
			password = '';
			onlinked?.();
		} catch (error) {
			const kind = toDataError(error).kind;
			failure =
				kind === 'auth' || kind === 'rejected' || kind === 'forbidden'
					? m.coffeecapp_sign_in_failed()
					: describeError(error);
		} finally {
			signingIn = false;
		}
	}
</script>

<div class="signed-out">
	<section class="panel" aria-labelledby="coffeecapp-sign-in-title">
		<span class="hero-glyph" aria-hidden="true"><IconCoffee /></span>
		<div class="copy">
			<h2 id="coffeecapp-sign-in-title">{m.coffeecapp_sign_in_title()}</h2>
			<p>{m.coffeecapp_sign_in_body()}</p>
		</div>
		{#if reason}<Banner tone="warning" role="status" message={reason} />{/if}
		{#if failure}<Banner tone="danger" role="alert" message={failure} />{/if}
		<form onsubmit={signIn} novalidate>
			<PhoneField
				label={m.coffeecapp_phone()}
				description={m.coffeecapp_phone_hint()}
				placeholder={m.coffeecapp_phone_placeholder()}
				bind:value={phone}
				bind:region
				error={attempted && !e164 ? m.coffeecapp_phone_invalid() : undefined}
				required
			/>
			<PasswordField
				label={m.coffeecapp_password()}
				bind:value={password}
				autocomplete="current-password"
				error={attempted && !password ? m.coffeecapp_password_required() : undefined}
				required
			/>
			<Button variant="solid" type="submit" full loading={signingIn}>
				{signingIn ? m.coffeecapp_signing_in() : m.coffeecapp_sign_in()}
			</Button>
		</form>
		{#if __DEMO__}<p class="muted">{m.coffeecapp_demo_sign_in_hint()}</p>{/if}
		<p class="create">{m.coffeecapp_account_in_app()}</p>
	</section>
</div>

<style>
	/* Narrow content starts at the page's edge, as every page's does. */
	.signed-out {
		display: grid;
		max-inline-size: 480px;
	}

	.panel {
		display: grid;
		gap: var(--sp-4);
		padding: var(--sp-6);
		border: 1px solid var(--hairline);
		border-radius: var(--r-lg);
		background: var(--surface-raised);
	}

	.copy {
		display: grid;
		gap: var(--sp-2);
	}

	h2,
	p {
		margin: 0;
	}

	h2 {
		font: var(--type-title-s);
	}

	p,
	.muted {
		color: var(--text-muted);
	}

	form {
		display: grid;
		gap: var(--sp-3);
	}

	.create {
		margin-block-start: var(--sp-2);
		padding-block-start: var(--sp-4);
		border-block-start: 1px solid var(--hairline);
	}

	.hero-glyph {
		display: inline-grid;
		place-items: center;
		inline-size: 56px;
		block-size: 56px;
		border-radius: var(--r-lg);
		background: var(--container);
		color: var(--on-container);
		font-size: 1.75rem;
	}
</style>
