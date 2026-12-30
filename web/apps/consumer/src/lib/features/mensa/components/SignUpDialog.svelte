<script lang="ts">
	import { untrack } from 'svelte';
	import IconArrowsClockwise from '~icons/ph/arrows-clockwise';
	import { m } from '#lib/paraglide/messages.js';
	import { telemetry } from '#lib/telemetry/index.ts';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Checkbox from '#lib/ui/Checkbox.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import PasswordField from '#lib/ui/PasswordField.svelte';
	import {
		asMensaLoginEmail,
		MENSA_PASSWORD_SPECIALS,
		passwordRuleViolations,
		type MensaPasswordRule
	} from '../model.ts';
	import {
		activationRefusalText,
		emailRefusalText,
		mensaErrorText,
		signUpRefusalTexts
	} from '../errorText.ts';
	import { CompassSignUpSession, CompassSignUpUnavailableError } from '../signUp.ts';

	interface Props {
		open: boolean;
		defaultUsername?: string;
		onactivated: (email: string, password: string) => void | Promise<void>;
	}

	let { open = $bindable(false), defaultUsername = '', onactivated }: Props = $props();

	let step = $state<'loading' | 'form' | 'code' | 'unavailable'>('loading');
	let firstName = $state('');
	let lastName = $state('');
	let email = $state('');
	let password = $state('');
	let passwordConfirm = $state('');
	let captcha = $state('');
	let privacy = $state(false);
	let activationCode = $state('');
	let activationEmail = $state('');

	let captchaSrc = $state<string | null>(null);
	let captchaLoading = $state(false);
	let busy = $state(false);
	let emailStatus = $state<'idle' | 'ok' | 'taken'>('idle');
	let emailMessage = $state('');
	let errors = $state<string[]>([]);

	let sessionHelper: CompassSignUpSession | null = null;
	let emailCheckTimer: ReturnType<typeof setTimeout> | undefined;
	let flowToken = 0;

	function clearCaptchaUrl() {
		if (captchaSrc) {
			URL.revokeObjectURL(captchaSrc);
			captchaSrc = null;
		}
	}

	async function startFlow(token: number) {
		clearCaptchaUrl();
		step = 'loading';
		errors = [];
		emailStatus = 'idle';
		emailMessage = '';
		firstName = '';
		lastName = '';
		email = defaultUsername.trim() ? asMensaLoginEmail(defaultUsername) : '';
		password = '';
		passwordConfirm = '';
		privacy = false;
		activationEmail = '';
		activationCode = '';
		captcha = '';
		const helper = new CompassSignUpSession();
		sessionHelper = helper;
		try {
			await helper.start();
			if (token !== flowToken) return;
			const nextUrl = await helper.captchaUrl();
			if (token !== flowToken) {
				URL.revokeObjectURL(nextUrl);
				return;
			}
			clearCaptchaUrl();
			captchaSrc = nextUrl;
			step = 'form';
			if (email.includes('@')) scheduleEmailCheck(email);
		} catch (err) {
			if (token !== flowToken) return;
			errors = [mensaErrorText(err, m.common_error_unexpected())];
			step = 'unavailable';
		}
	}

	async function refreshCaptcha() {
		if (!sessionHelper) return;
		const token = flowToken;
		captchaLoading = true;
		try {
			const nextUrl = await sessionHelper.captchaUrl();
			if (token !== flowToken) {
				URL.revokeObjectURL(nextUrl);
				return;
			}
			clearCaptchaUrl();
			captchaSrc = nextUrl;
		} catch {
			if (token === flowToken && step !== 'loading') step = 'unavailable';
		} finally {
			if (token === flowToken) captchaLoading = false;
		}
	}

	function scheduleEmailCheck(target: string) {
		clearTimeout(emailCheckTimer);
		emailStatus = 'idle';
		emailMessage = '';
		const checkedTarget = target.trim();
		const token = flowToken;
		if (!sessionHelper || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(checkedTarget)) return;
		emailCheckTimer = setTimeout(() => {
			void sessionHelper?.checkEmail(checkedTarget).then((reply) => {
				if (token !== flowToken || email.trim() !== checkedTarget || !reply) return;
				if (reply.ok) {
					emailStatus = 'ok';
					emailMessage = m.mensa_signup_email_ok();
				} else {
					emailStatus = 'taken';
					emailMessage = emailRefusalText(reply.message);
				}
			});
		}, 300);
	}

	const PASSWORD_RULE_ORDER: readonly MensaPasswordRule[] = [
		'length',
		'case',
		'digit',
		'special',
		'allowed'
	];

	function passwordRuleLabel(rule: MensaPasswordRule): string {
		switch (rule) {
			case 'length':
				return m.mensa_signup_rule_length();
			case 'case':
				return m.mensa_signup_rule_case();
			case 'digit':
				return m.mensa_signup_rule_digit();
			case 'special':
				return m.mensa_signup_rule_special({ specials: MENSA_PASSWORD_SPECIALS });
			case 'allowed':
				return m.mensa_signup_rule_allowed({ specials: MENSA_PASSWORD_SPECIALS });
		}
	}

	$effect(() => {
		if (!open) {
			flowToken++;
			clearTimeout(emailCheckTimer);
			untrack(() => clearCaptchaUrl());
			return;
		}
		const token = ++flowToken;
		untrack(() => void startFlow(token));
		return () => {
			flowToken++;
			clearTimeout(emailCheckTimer);
			untrack(() => clearCaptchaUrl());
		};
	});

	const brokenPasswordRules = $derived(passwordRuleViolations(password));
	const passwordMismatch = $derived(passwordConfirm.length > 0 && password !== passwordConfirm);

	async function submitForm(event: SubmitEvent) {
		event.preventDefault();
		if (!sessionHelper || busy || brokenPasswordRules.length > 0 || passwordMismatch || !privacy) {
			return;
		}
		busy = true;
		errors = [];
		const timing = telemetry.start('mensa_signup');
		try {
			const reply = await sessionHelper.submit({
				firstName,
				lastName,
				email,
				password,
				passwordConfirm,
				captcha
			});
			timing.stop(reply.kind === 'needs_activation' ? 'ok' : 'rejected');
			if (reply.kind === 'needs_activation') {
				activationEmail = reply.email || email.trim();
				step = 'code';
			} else {
				errors = signUpRefusalTexts(reply.reasons);
				captcha = '';
				await refreshCaptcha();
			}
		} catch (err) {
			if (err instanceof CompassSignUpUnavailableError) timing.stop('unavailable');
			else timing.fail(err);
			if (err instanceof CompassSignUpUnavailableError) {
				step = 'unavailable';
			} else {
				errors = [mensaErrorText(err, m.common_error_unexpected())];
			}
		} finally {
			busy = false;
		}
	}

	async function submitActivation(event: SubmitEvent) {
		event.preventDefault();
		if (!sessionHelper || busy || !activationCode.trim()) return;
		busy = true;
		errors = [];
		try {
			const reply = await sessionHelper.activate(activationEmail, activationCode);
			if (reply.ok) {
				await onactivated(activationEmail, password);
				open = false;
			} else {
				errors = [activationRefusalText(reply.message)];
			}
		} catch (err) {
			if (err instanceof CompassSignUpUnavailableError) {
				step = 'unavailable';
			} else {
				errors = [mensaErrorText(err, m.common_error_unexpected())];
			}
		} finally {
			busy = false;
		}
	}
</script>

<Dialog
	bind:open
	title={step === 'code' ? m.mensa_signup_code_title() : m.mensa_signup_title()}
	size="md"
	dismissible={!busy}
>
	<div class="signup-body">
		{#if errors.length}
			<Banner tone="danger" role="alert" message={errors.join(' · ')} />
		{/if}

		{#if step === 'loading'}
			<p class="muted">{m.mensa_signup_loading()}</p>
		{:else if step === 'form'}
			<form id="mensa-signup-form" class="signup-form" onsubmit={submitForm}>
				<div class="name-grid">
					<label>
						<span>{m.mensa_signup_first_name()}</span>
						<input type="text" bind:value={firstName} required disabled={busy} />
					</label>
					<label>
						<span>{m.mensa_signup_last_name()}</span>
						<input type="text" bind:value={lastName} required disabled={busy} />
					</label>
				</div>
				<label>
					<span>{m.mensa_email()}</span>
					<input
						type="email"
						bind:value={email}
						oninput={() => scheduleEmailCheck(email)}
						required
						disabled={busy}
					/>
					{#if emailMessage}
						<small class:error={emailStatus === 'taken'} class:ok={emailStatus === 'ok'}>
							{emailMessage}
						</small>
					{/if}
				</label>
				<PasswordField
					label={m.mensa_password()}
					bind:value={password}
					autocomplete="new-password"
					required
					disabled={busy}
				/>
				{#if password.length > 0}
					<ul class="password-rules">
						{#each PASSWORD_RULE_ORDER as rule (rule)}
							{@const broken = brokenPasswordRules.includes(rule)}
							<li class:ok={!broken} class:error={broken}>{passwordRuleLabel(rule)}</li>
						{/each}
					</ul>
				{/if}
				<PasswordField
					label={m.mensa_repeat_password()}
					bind:value={passwordConfirm}
					error={passwordMismatch ? m.mensa_password_mismatch() : undefined}
					autocomplete="new-password"
					required
					disabled={busy}
				/>
				<div class="captcha-row">
					<label class="captcha-input">
						<span>{m.mensa_signup_captcha()}</span>
						<input type="text" bind:value={captcha} autocomplete="off" required disabled={busy} />
					</label>
					<div class="captcha-preview">
						{#if captchaSrc}
							<img src={captchaSrc} alt={m.mensa_signup_captcha()} />
						{/if}
						<Button
							variant="outline"
							size="sm"
							icon={IconArrowsClockwise}
							loading={captchaLoading}
							disabled={busy}
							onclick={refreshCaptcha}
						>
							{m.mensa_signup_captcha_refresh()}
						</Button>
					</div>
				</div>
				<div class="privacy-block">
					<Checkbox bind:checked={privacy} label={m.mensa_signup_privacy()} />
					<a
						class="fallback-link"
						href="https://unibicocca.compasscloud.it/privacy"
						target="_blank"
						rel="noopener noreferrer"
					>
						{m.mensa_signup_privacy_link()}
					</a>
				</div>
				{#if __DEMO__}<p class="muted">{m.mensa_signup_demo_hint()}</p>{/if}
			</form>
		{:else if step === 'code'}
			<form id="mensa-activation-form" class="signup-form" onsubmit={submitActivation}>
				<p class="muted">{m.mensa_signup_code_hint({ email: activationEmail })}</p>
				<label>
					<span>{m.mensa_signup_code_label()}</span>
					<input
						type="text"
						inputmode="numeric"
						bind:value={activationCode}
						required
						disabled={busy}
					/>
				</label>
				{#if __DEMO__}<p class="muted">{m.mensa_signup_demo_hint()}</p>{/if}
			</form>
		{:else}
			<p class="muted">{m.mensa_signup_fallback()}</p>
			<div class="unavailable-actions">
				<Button
					variant="tonal"
					size="sm"
					onclick={() => {
						const token = ++flowToken;
						void startFlow(token);
					}}
				>
					{m.mensa_retry()}
				</Button>
				<a
					class="fallback-link"
					href="https://unibicocca.compasscloud.it/api/apps/v1/mylunch/auth/getToken"
					target="_blank"
					rel="noopener noreferrer"
				>
					{m.mensa_open_registration()}
				</a>
			</div>
		{/if}
	</div>

	{#snippet footer()}
		{#if step === 'code'}
			<Button variant="outline" disabled={busy} onclick={() => (step = 'form')}>
				{m.mensa_signup_edit()}
			</Button>
			<Button
				variant="solid"
				type="submit"
				form="mensa-activation-form"
				loading={busy}
				disabled={busy || !activationCode.trim()}
			>
				{m.mensa_signup_activate()}
			</Button>
		{:else if step === 'form'}
			<Button variant="outline" disabled={busy} onclick={() => (open = false)}>
				{m.ui_close()}
			</Button>
			<Button
				variant="solid"
				type="submit"
				form="mensa-signup-form"
				loading={busy}
				disabled={busy ||
					!firstName.trim() ||
					!lastName.trim() ||
					!email.trim() ||
					!password ||
					brokenPasswordRules.length > 0 ||
					passwordMismatch ||
					!captcha.trim() ||
					!privacy}
			>
				{m.mensa_signup_submit()}
			</Button>
		{:else}
			<Button variant="outline" onclick={() => (open = false)}>{m.ui_close()}</Button>
		{/if}
	{/snippet}
</Dialog>

<style>
	.signup-body,
	.signup-form {
		display: grid;
		gap: var(--sp-3);
	}
	.name-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--sp-3);
	}
	.signup-form label {
		display: grid;
		gap: var(--sp-1);
		color: var(--text-muted);
		font: var(--type-meta);
	}
	.signup-form input {
		inline-size: 100%;
		border: 1px solid var(--hairline-strong);
		border-radius: var(--r-md);
		padding: var(--sp-3);
		background: var(--surface);
		color: var(--text);
		font: var(--type-body);
	}
	.captcha-row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: end;
		gap: var(--sp-3);
	}
	.captcha-preview {
		display: grid;
		gap: var(--sp-2);
		justify-items: end;
	}
	.captcha-preview img {
		width: auto;
		max-width: 100%;
		height: 44px;
		object-fit: contain;
		border: 1px solid var(--hairline);
		border-radius: var(--r-sm);
		background: #ffffff;
	}
	.ok {
		color: var(--success);
	}
	.error {
		color: var(--danger);
	}
	.muted {
		margin: 0;
		color: var(--text-muted);
		font: var(--type-meta);
	}
	.fallback-link {
		color: var(--accent-text);
		font-weight: 600;
	}
	.password-rules {
		display: grid;
		gap: 2px;
		margin: 0;
		padding-inline-start: var(--sp-5);
		font: var(--type-meta);
	}
	.privacy-block,
	.unavailable-actions {
		display: grid;
		gap: var(--sp-2);
	}
	.unavailable-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--sp-3);
	}
	@media (width < 520px) {
		.name-grid,
		.captcha-row {
			grid-template-columns: minmax(0, 1fr);
		}
		.captcha-preview {
			justify-items: start;
		}
	}
</style>
