<script lang="ts">
	import { onDestroy } from 'svelte';
	import IconAt from '~icons/ph/at';
	import IconBookOpen from '~icons/ph/book-open-text';
	import IconCheck from '~icons/ph/check-bold';
	import IconCoffee from '~icons/ph/coffee';
	import IconEnvelopeSimple from '~icons/ph/envelope-simple';
	import IconForkKnife from '~icons/ph/fork-knife';
	import IconGraduationCap from '~icons/ph/graduation-cap';
	import IconKey from '~icons/ph/key';
	import IconLockKey from '~icons/ph/lock-key';
	import IconPaperPlaneTilt from '~icons/ph/paper-plane-tilt';
	import IconShieldWarning from '~icons/ph/shield-warning';
	import PhoneField from '#lib/features/coffeecapp/components/PhoneField.svelte';
	import SignUpDialog from '#lib/features/mensa/components/SignUpDialog.svelte';
	import {
		CompassPasswordResetUnavailableError,
		requestMensaPasswordReset
	} from '#lib/features/mensa/passwordReset.ts';
	import PinField from '#lib/features/settings/components/security/PinField.svelte';
	import { PIN_MIN } from '#lib/features/settings/lock/pin.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Overlay from '#lib/ui/Overlay.svelte';
	import PasswordField from '#lib/ui/PasswordField.svelte';
	import Spinner from '#lib/ui/Spinner.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import type { OnboardingController } from '../onboarding.svelte.ts';
	import ForgotPassword from './ForgotPassword.svelte';
	import MoodleAuthFlow from './MoodleAuthFlow.svelte';

	interface Props {
		flow: OnboardingController;
	}

	let { flow }: Props = $props();

	const id = $props.id();

	let pinFirst = $state('');
	let pinConfirm = $state('');
	let pinError = $state<string>();
	let esse3EmailInput = $state<HTMLInputElement>();

	// Affluences custom email draft when user chooses "Use another email"
	let affluencesEmailDraft = $state('');

	// Mensa modal sub-modes (login, password reset, temporary password replacement)
	let mensaMode = $state<'login' | 'reset'>('login');
	let resetEmail = $state('');
	let resetSending = $state(false);
	let resetError = $state<string | null>(null);
	let resetSentTo = $state<string | null>(null);
	let newMensaPassword = $state('');
	let repeatMensaPassword = $state('');

	$effect(() => {
		if (flow.affluencesEditingEmail) {
			affluencesEmailDraft = flow.effectiveAffluencesEmail;
		}
	});

	$effect(() => {
		if (!flow.moodleModalOpen) {
			flow.moodlePopup = null;
		}
	});

	const showEsse3Suffix = $derived(!flow.esse3Email.includes('@'));
	const esse3InlineBadCreds = $derived(flow.esse3Failure === 'bad_credentials');
	const esse3SheetFailure = $derived(
		flow.esse3Failure !== null && flow.esse3Failure !== 'bad_credentials' ? flow.esse3Failure : null
	);

	// Poll Affluences every 4s while modal is open and awaiting link click.
	let pollTimer: ReturnType<typeof setInterval> | undefined;
	$effect(() => {
		clearInterval(pollTimer);
		if (
			flow.affluencesModalOpen &&
			flow.affluencesStatus === 'awaiting_action' &&
			flow.affluencesUuid
		) {
			pollTimer = setInterval(() => {
				if (document.visibilityState === 'visible' && navigator.onLine) {
					void flow.verifyAffluencesLink(true).then((ok) => {
						if (ok && flow.step === 'affluences') {
							setTimeout(() => {
								flow.affluencesModalOpen = false;
								if (flow.step === 'affluences') flow.next();
							}, 900);
						}
					});
				}
			}, 4_000);
		}
		return () => clearInterval(pollTimer);
	});

	onDestroy(() => clearInterval(pollTimer));

	/*
	 * Enter in the address goes on to the password while that is empty, as sign-in forms do. Not the
	 * Enter that confirms an input method's composition: Safari sends that one with isComposing
	 * false, told apart only by the keyCode 229 every key pressed while composing carries.
	 */
	function toPassword(event: KeyboardEvent & { currentTarget: HTMLInputElement }) {
		if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
		if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
		const password = event.currentTarget.form?.querySelector<HTMLInputElement>(
			'input[autocomplete="current-password"]'
		);
		if (!password || password.value) return;
		event.preventDefault();
		password.focus();
	}

	function handleVisibilityChange() {
		if (
			document.visibilityState === 'visible' &&
			flow.affluencesModalOpen &&
			flow.affluencesStatus === 'awaiting_action' &&
			flow.affluencesUuid
		) {
			void flow.verifyAffluencesLink(true).then((ok) => {
				if (ok && flow.step === 'affluences') {
					setTimeout(() => {
						flow.affluencesModalOpen = false;
						if (flow.step === 'affluences') flow.next();
					}, 900);
				}
			});
		}
	}

	function submitPin(event: SubmitEvent) {
		event.preventDefault();
		if (pinFirst.length < PIN_MIN) {
			pinError = m.onboarding_protection_pin_body();
			return;
		}
		if (pinFirst !== pinConfirm) {
			pinError = m.onboarding_protection_pin_mismatch();
			return;
		}
		pinError = undefined;
		flow.confirmPin(pinFirst);
		pinFirst = '';
		pinConfirm = '';
	}

	async function submitMensaReset(event: SubmitEvent) {
		event.preventDefault();
		const target = resetEmail.trim();
		if (!target || resetSending) return;
		resetSending = true;
		resetError = null;
		try {
			const reply = await requestMensaPasswordReset(target);
			switch (reply.kind) {
				case 'sent':
					resetSentTo = target;
					break;
				case 'invalid_email':
					resetError = m.mensa_reset_error_invalid_email();
					break;
				case 'unknown_account':
					resetError = m.mensa_reset_error_unknown_email();
					break;
				case 'captcha_invalid':
					resetError = m.mensa_reset_error_captcha();
					break;
				case 'disabled':
				case 'server_error':
					resetError = reply.message || m.mensa_reset_error_unavailable();
					break;
			}
		} catch (err) {
			resetError =
				err instanceof CompassPasswordResetUnavailableError
					? m.mensa_reset_error_unavailable()
					: m.mensa_reset_error_network();
		} finally {
			resetSending = false;
		}
	}

	const mensaPasswordsMismatch = $derived(
		repeatMensaPassword.length > 0 && newMensaPassword !== repeatMensaPassword
	);
	const canChangeMensaPassword = $derived(
		!flow.mensaPasswordChanging &&
			newMensaPassword.length > 0 &&
			newMensaPassword === repeatMensaPassword
	);

	const mensaModalTitle = $derived.by(() => {
		if (flow.mensaTemporaryPassword) return m.mensa_temporary_password_title();
		if (mensaMode === 'reset') return m.mensa_reset_title();
		return m.onboarding_service_mensa();
	});

	const esse3FailureCopy = $derived.by(() => {
		switch (esse3SheetFailure) {
			case 'already_signed_in':
				return m.onboarding_error_esse3_already_signed_in();
			case 'timeout':
				return m.auth_error_timeout();
			case 'no_connection':
				return m.common_error_offline();
			case 'unavailable':
				return m.auth_error_esse3_unavailable();
			default:
				return m.onboarding_error_esse3_unknown();
		}
	});
	const elearningErrorCopy = $derived.by(() => {
		switch (flow.elearningError) {
			case null:
			case 'unknown':
			case 'bad_credentials':
			case 'already_signed_in':
			case 'other_account':
			case 'signin_failed':
				return m.onboarding_error_elearning_unknown();
			case 'timeout':
				return m.auth_error_timeout();
			case 'no_connection':
				return m.common_error_offline();
			case 'unavailable':
				return m.common_error_unavailable();
			case 'no_private_token':
				return m.onboarding_error_elearning_incomplete();
			case 'no_window':
				return m.onboarding_error_elearning_no_window();
			case 'not_answering':
				return m.common_error_storage_not_answering();
			default:
				return flow.elearningError satisfies never;
		}
	});
</script>

<svelte:document onvisibilitychange={handleVisibilityChange} />

<!-- 1. ESSE3 Credential Modal -->
<Overlay
	bind:open={flow.esse3ModalOpen}
	title={m.onboarding_esse3_modal_title()}
	size="sm"
	dismissible={flow.esse3Status !== 'loading'}
	onclose={() => {
		flow.esse3Failure = null;
	}}
>
	{#if esse3SheetFailure}
		<div class="error-sheet" role="alert">
			<span class="error-badge"><IconShieldWarning aria-hidden="true" /></span>
			<h3>{m.onboarding_error_esse3_title()}</h3>
			<p>{esse3FailureCopy}</p>
		</div>
	{:else}
		<form
			id="{id}-esse3"
			class="modal-form"
			novalidate
			onsubmit={(e) => {
				e.preventDefault();
				void flow.submitEsse3();
			}}
		>
			<div class="modal-badge-row">
				<span class="cookie-badge"><IconGraduationCap aria-hidden="true" /></span>
				<span class="badge-hint">{m.onboarding_esse3_modal_subtitle()}</span>
			</div>

			<div class="email-wrap">
				<TextField
					label={m.onboarding_esse3_email_label()}
					placeholder={m.onboarding_esse3_email_placeholder()}
					icon={IconAt}
					name="username"
					autocomplete="username"
					autocapitalize="none"
					autocorrect="off"
					spellcheck={false}
					readonly={flow.esse3Status === 'loading'}
					error={flow.esse3EmailInvalid ? m.onboarding_esse3_email_error() : undefined}
					bind:input={esse3EmailInput}
					bind:value={flow.esse3Email}
					onkeydown={toPassword}
					oninput={() => {
						flow.esse3EmailInvalid = false;
						if (flow.esse3Failure === 'bad_credentials') flow.esse3Failure = null;
					}}
				>
					{#snippet ending()}
						{#if showEsse3Suffix}
							<!-- svelte-ignore a11y_no_static_element_interactions -->
							<span
								class="domain-suffix"
								translate="no"
								onmousedown={(e) => {
									e.preventDefault();
									esse3EmailInput?.focus();
								}}
							>
								@campus.unimib.it
							</span>
						{/if}
					{/snippet}
				</TextField>
			</div>

			<div class="pw-wrap">
				<PasswordField
					label={m.onboarding_esse3_password_label()}
					name="password"
					autocomplete="current-password"
					enterkeyhint="go"
					readonly={flow.esse3Status === 'loading'}
					error={esse3InlineBadCreds ? m.auth_error_bad_credentials() : undefined}
					bind:value={flow.esse3Password}
					oninput={() => {
						if (flow.esse3Failure === 'bad_credentials') flow.esse3Failure = null;
					}}
				/>
				<ForgotPassword />
			</div>
		</form>
	{/if}

	{#snippet footer()}
		{#if esse3SheetFailure}
			<Button variant="tonal" onclick={() => (flow.esse3Failure = null)}>
				{m.onboarding_back()}
			</Button>
			{#if esse3SheetFailure !== 'already_signed_in'}
				<Button variant="solid" onclick={() => void flow.submitEsse3()}>
					{m.onboarding_error_retry()}
				</Button>
			{/if}
		{:else}
			<Button
				type="submit"
				form="{id}-esse3"
				variant="solid"
				loading={flow.esse3Status === 'loading'}
				disabled={!flow.esse3Email.trim() || !flow.esse3Password}
			>
				{m.onboarding_esse3_cta()}
			</Button>
		{/if}
	{/snippet}
</Overlay>

{#snippet moodleFailed()}
	<Button variant="tonal" onclick={() => (flow.moodleModalOpen = false)}>
		{m.onboarding_close()}
	</Button>
	<Button variant="solid" onclick={() => flow.retryMoodle()}>
		{m.onboarding_error_retry()}
	</Button>
{/snippet}

<!-- 2. Moodle SSO Modal (a separate tab with the remote DOM-mirrored sign-in) -->
<Overlay
	bind:open={flow.moodleModalOpen}
	title={m.onboarding_elearning_modal_title()}
	size="sm"
	dismissible={flow.elearningStatus !== 'loading'}
	footer={flow.moodleModalOpen && flow.elearningError && flow.elearningStatus !== 'loading'
		? moodleFailed
		: undefined}
>
	{#if flow.moodleModalOpen}
		{#if flow.elearningStatus === 'loading'}
			<div class="center-state" role="status">
				<Spinner size={28} />
				<p>{m.onboarding_elearning_completing()}</p>
			</div>
		{:else if flow.elearningError}
			<div class="error-sheet" role="alert">
				<span class="error-badge"><IconShieldWarning aria-hidden="true" /></span>
				<!-- Without an answer nobody knows how the sign-in went: it may well have worked. -->
				<h3>
					{flow.elearningError === 'not_answering'
						? m.onboarding_elearning_unfinished_title()
						: m.onboarding_error_elearning_title()}
				</h3>
				<p>{elearningErrorCopy}</p>
			</div>
		{:else}
			<MoodleAuthFlow
				initialPopup={flow.moodlePopup}
				launch={() => flow.moodle.launch()}
				accepts={(state) => flow.moodle.opens(state)}
				onauthenticated={async (tokens) => {
					await flow.completeElearning(tokens);
				}}
				onerror={(code) => flow.failMoodle(code)}
				ongivenup={() => flow.leftMoodle()}
			/>
		{/if}
	{/if}
</Overlay>

<!-- 3. Affluences Email Magic-Link Modal -->
<Overlay
	bind:open={flow.affluencesModalOpen}
	title={m.onboarding_service_affluences()}
	subtitle={m.library_login_page_subtitle()}
	size="sm"
	dismissible={flow.affluencesStatus !== 'loading'}
>
	<div class="modal-form">
		{#if flow.affluencesStatus === 'connected'}
			<div class="center-state" role="status">
				<span class="ok-badge"><IconCheck aria-hidden="true" /></span>
				<h3>{m.onboarding_affluences_connected()}</h3>
			</div>
		{:else if flow.affluencesNoBookingsEmail}
			<div class="center-state" role="status">
				<span class="cookie-badge"><IconBookOpen aria-hidden="true" /></span>
				<h3>{m.onboarding_affluences_no_bookings_title()}</h3>
				<p>{m.onboarding_affluences_no_bookings_body({ email: flow.affluencesNoBookingsEmail })}</p>
			</div>
		{:else if flow.affluencesEditingEmail}
			<form
				id="{id}-affluences"
				class="modal-form"
				novalidate
				onsubmit={(e) => {
					e.preventDefault();
					void flow.sendAffluencesLink(affluencesEmailDraft);
				}}
			>
				<p class="muted-copy">{m.onboarding_affluences_will_send_link()}</p>
				<TextField
					label={m.onboarding_affluences_email_label()}
					icon={IconAt}
					type="email"
					autocomplete="email"
					readonly={flow.affluencesStatus === 'loading'}
					bind:value={affluencesEmailDraft}
				/>
				{#if flow.affluencesError}
					<Banner tone="danger" role="alert" message={flow.affluencesError} />
				{/if}
			</form>
		{:else}
			<div class="email-pill">
				<IconAt aria-hidden="true" />
				<span translate="no">{flow.effectiveAffluencesEmail || '—'}</span>
			</div>

			{#if flow.affluencesError}
				<Banner tone="danger" role="alert" message={flow.affluencesError} />
			{/if}
			{#if flow.affluencesNotOpened}
				<Banner tone="warning" role="status" message={m.onboarding_error_link_not_opened_body()} />
			{/if}

			<p class="muted-copy">
				{flow.affluencesStatus === 'awaiting_action'
					? m.library_link_sent()
					: m.library_will_send_link()}
			</p>
		{/if}
	</div>

	{#snippet footer()}
		{#if flow.affluencesStatus === 'connected'}
			<Button
				variant="solid"
				onclick={() => {
					flow.affluencesModalOpen = false;
					if (flow.step === 'affluences') flow.next();
				}}
			>
				{m.onboarding_continue()}
			</Button>
		{:else if flow.affluencesNoBookingsEmail}
			<Button
				variant="tonal"
				onclick={() => {
					flow.affluencesNoBookingsEmail = null;
					flow.affluencesEditingEmail = true;
				}}
			>
				{m.onboarding_affluences_use_another_email()}
			</Button>
			<Button variant="solid" onclick={() => flow.skipAffluences()}>
				{m.onboarding_continue()}
			</Button>
		{:else if flow.affluencesEditingEmail}
			<Button
				type="submit"
				form="{id}-affluences"
				variant="solid"
				icon={IconPaperPlaneTilt}
				loading={flow.affluencesStatus === 'loading'}
				disabled={!affluencesEmailDraft.trim()}
			>
				{m.onboarding_affluences_send_cta()}
			</Button>
		{:else if flow.affluencesStatus === 'awaiting_action'}
			<Button
				variant="ghost"
				icon={IconPaperPlaneTilt}
				onclick={() => void flow.sendAffluencesLink()}
			>
				{m.library_resend()}
			</Button>
			<Button
				variant="solid"
				icon={IconEnvelopeSimple}
				onclick={async () => {
					const ok = await flow.verifyAffluencesLink(false);
					if (ok && flow.step === 'affluences') {
						setTimeout(() => {
							flow.affluencesModalOpen = false;
							if (flow.step === 'affluences') flow.next();
						}, 900);
					}
				}}
			>
				{m.onboarding_affluences_verify_cta()}
			</Button>
		{:else}
			<Button
				variant="solid"
				icon={IconPaperPlaneTilt}
				loading={flow.affluencesStatus === 'loading'}
				disabled={!flow.effectiveAffluencesEmail}
				onclick={() => void flow.sendAffluencesLink()}
			>
				{m.onboarding_affluences_send_cta()}
			</Button>
		{/if}
	{/snippet}
</Overlay>

<!-- 4. Mensa (Fresh & Natural) Login / Reset / New-Password Modal -->
<Overlay
	bind:open={flow.mensaModalOpen}
	title={mensaModalTitle}
	size="sm"
	dismissible={flow.mensaStatus !== 'loading' && !flow.mensaPasswordChanging && !resetSending}
	onclose={() => {
		if (flow.mensaTemporaryPassword) {
			flow.keepTemporaryMensaPassword();
		}
		mensaMode = 'login';
		resetError = null;
		resetSentTo = null;
		newMensaPassword = '';
		repeatMensaPassword = '';
	}}
>
	{#if flow.mensaTemporaryPassword}
		<form
			id="{id}-mensa-password"
			class="modal-form"
			novalidate
			onsubmit={(e) => {
				e.preventDefault();
				if (canChangeMensaPassword) void flow.changeMensaPassword(newMensaPassword);
			}}
		>
			<div class="modal-badge-row">
				<span class="cookie-badge"><IconKey aria-hidden="true" /></span>
				<span class="badge-hint">{m.mensa_temporary_password_body()}</span>
			</div>

			<PasswordField
				label={m.mensa_new_password()}
				autocomplete="new-password"
				readonly={flow.mensaPasswordChanging}
				bind:value={newMensaPassword}
			/>

			<PasswordField
				label={m.mensa_repeat_password()}
				autocomplete="new-password"
				readonly={flow.mensaPasswordChanging}
				error={mensaPasswordsMismatch
					? m.mensa_password_mismatch()
					: flow.mensaPasswordChangeFailed
						? m.mensa_temporary_password_failed()
						: undefined}
				bind:value={repeatMensaPassword}
			/>
		</form>
	{:else if mensaMode === 'reset'}
		{#if resetSentTo}
			<div class="center-state" role="status">
				<span class="ok-badge"><IconEnvelopeSimple aria-hidden="true" /></span>
				<h3>{m.mensa_reset_sent_title()}</h3>
				<p>{m.mensa_reset_sent_body({ email: resetSentTo })}</p>
				<p class="muted-copy">{m.mensa_reset_spam()}</p>
			</div>
		{:else}
			<form id="{id}-mensa-reset" class="modal-form" novalidate onsubmit={submitMensaReset}>
				<div class="modal-badge-row">
					<span class="cookie-badge"><IconKey aria-hidden="true" /></span>
					<span class="badge-hint">{m.mensa_reset_body()}</span>
				</div>

				<TextField
					label={m.onboarding_mensa_email_label()}
					icon={IconAt}
					type="email"
					autocomplete="email"
					readonly={resetSending}
					error={resetError ?? undefined}
					bind:value={resetEmail}
					oninput={() => {
						resetError = null;
					}}
				/>
			</form>
		{/if}
	{:else}
		<form
			id="{id}-mensa"
			class="modal-form"
			novalidate
			onsubmit={(e) => {
				e.preventDefault();
				void flow.submitMensa();
			}}
		>
			<div class="modal-badge-row">
				<span class="cookie-badge"><IconForkKnife aria-hidden="true" /></span>
				<span class="badge-hint">{m.onboarding_mensa_open_cta()}</span>
			</div>

			{#if flow.mensaBadCredentials}
				<Banner
					tone="danger"
					role="alert"
					message={`${m.onboarding_error_mensa_credentials_title()} — ${m.onboarding_error_mensa_credentials_body()}`}
				/>
			{:else if flow.mensaError}
				<Banner tone="danger" role="alert" message={flow.mensaError} />
			{/if}

			<TextField
				label={m.onboarding_mensa_email_label()}
				icon={IconAt}
				type="email"
				autocomplete="email"
				readonly={flow.mensaStatus === 'loading'}
				value={flow.mensaEmail || flow.normalizedEmail}
				onkeydown={toPassword}
				oninput={(e) => {
					flow.mensaEmail = e.currentTarget.value;
					flow.mensaBadCredentials = false;
				}}
			/>

			<div class="pw-wrap">
				<PasswordField
					label={m.onboarding_mensa_password_label()}
					autocomplete="current-password"
					readonly={flow.mensaStatus === 'loading'}
					bind:value={flow.mensaPassword}
					oninput={() => {
						flow.mensaBadCredentials = false;
					}}
				/>
				<button
					type="button"
					class="forgot-link"
					disabled={flow.mensaStatus === 'loading'}
					onclick={() => {
						resetEmail = flow.effectiveMensaEmail;
						resetError = null;
						resetSentTo = null;
						mensaMode = 'reset';
					}}
				>
					{m.auth_forgot_password()}
				</button>
			</div>
		</form>
	{/if}

	{#snippet footer()}
		{#if flow.mensaTemporaryPassword}
			<Button
				variant="ghost"
				disabled={flow.mensaPasswordChanging}
				onclick={() => flow.keepTemporaryMensaPassword()}
			>
				{m.mensa_temporary_password_keep()}
			</Button>
			<Button
				type="submit"
				form="{id}-mensa-password"
				variant="solid"
				loading={flow.mensaPasswordChanging}
				disabled={!canChangeMensaPassword}
			>
				{m.mensa_temporary_password_change()}
			</Button>
		{:else if mensaMode === 'reset' && resetSentTo}
			<Button
				variant="tonal"
				onclick={() => {
					resetSentTo = null;
					resetError = null;
				}}
			>
				{m.mensa_reset_try_another()}
			</Button>
			<Button
				variant="solid"
				onclick={() => {
					if (resetSentTo) flow.mensaEmail = resetSentTo;
					mensaMode = 'login';
					resetSentTo = null;
				}}
			>
				{m.mensa_reset_back_to_login()}
			</Button>
		{:else if mensaMode === 'reset'}
			<Button
				variant="ghost"
				disabled={resetSending}
				onclick={() => {
					mensaMode = 'login';
					resetError = null;
				}}
			>
				{m.mensa_reset_back_to_login()}
			</Button>
			<Button
				type="submit"
				form="{id}-mensa-reset"
				variant="solid"
				loading={resetSending}
				disabled={!resetEmail.trim()}
			>
				{m.mensa_reset_submit()}
			</Button>
		{:else}
			<Button
				variant="ghost"
				disabled={flow.mensaStatus === 'loading'}
				onclick={() => {
					flow.mensaModalOpen = false;
					flow.mensaSignUpOpen = true;
				}}
			>
				{m.onboarding_mensa_create_account()}
			</Button>
			<Button
				type="submit"
				form="{id}-mensa"
				variant="solid"
				loading={flow.mensaStatus === 'loading'}
				disabled={!flow.effectiveMensaEmail || !flow.mensaPassword}
			>
				{m.onboarding_mensa_cta()}
			</Button>
		{/if}
	{/snippet}
</Overlay>

<SignUpDialog
	bind:open={flow.mensaSignUpOpen}
	defaultUsername={flow.effectiveMensaEmail}
	onactivated={async (email, password) => {
		flow.mensaEmail = email;
		await flow.submitMensa(email, password);
	}}
/>

<!-- 5. CoffeecApp Sign-In Modal, with the sign-up and the password reset -->
<Overlay
	bind:open={flow.coffeecAppModalOpen}
	title={m.coffeecapp_sign_in_title()}
	size="sm"
	dismissible={flow.coffeecAppStatus !== 'loading'}
>
	<form
		id="{id}-coffeecapp"
		class="modal-form"
		novalidate
		onsubmit={(e) => {
			e.preventDefault();
			void flow.submitCoffeecApp();
		}}
	>
		<div class="modal-badge-row">
			<span class="cookie-badge"><IconCoffee aria-hidden="true" /></span>
			<span class="badge-hint">{m.coffeecapp_sign_in_body()}</span>
		</div>

		{#if flow.coffeecAppError}
			<Banner tone="danger" role="alert" message={flow.coffeecAppError} />
		{/if}

		<PhoneField
			label={m.coffeecapp_phone()}
			description={m.coffeecapp_phone_hint()}
			placeholder={m.coffeecapp_phone_placeholder()}
			readonly={flow.coffeecAppStatus === 'loading'}
			bind:value={flow.coffeecAppPhone}
			bind:region={flow.coffeecAppRegion}
			error={flow.coffeecAppPhoneInvalid ? m.coffeecapp_phone_invalid() : undefined}
			oninput={() => {
				flow.coffeecAppBadCredentials = false;
				flow.coffeecAppPhoneInvalid = false;
			}}
		/>

		<PasswordField
			label={m.coffeecapp_password()}
			autocomplete="current-password"
			enterkeyhint="go"
			readonly={flow.coffeecAppStatus === 'loading'}
			error={flow.coffeecAppBadCredentials ? m.coffeecapp_sign_in_failed() : undefined}
			bind:value={flow.coffeecAppPassword}
			oninput={() => {
				flow.coffeecAppBadCredentials = false;
			}}
		/>

		<p class="muted-copy">{m.coffeecapp_account_in_app()}</p>

		{#if __DEMO__}
			<p class="muted-copy">{m.coffeecapp_demo_sign_in_hint()}</p>
		{/if}
	</form>

	{#snippet footer()}
		<Button
			type="submit"
			form="{id}-coffeecapp"
			variant="solid"
			loading={flow.coffeecAppStatus === 'loading'}
			disabled={!flow.coffeecAppPhone.trim() || !flow.coffeecAppPassword}
		>
			{m.coffeecapp_sign_in()}
		</Button>
	{/snippet}
</Overlay>

<!-- 6. Browser PIN Setup Modal (Account Protection Step) -->
<Overlay
	bind:open={flow.pinModalOpen}
	title={m.onboarding_protection_pin_title()}
	subtitle={m.onboarding_protection_pin_body()}
	size="sm"
	onclose={() => {
		pinFirst = '';
		pinConfirm = '';
		pinError = undefined;
	}}
>
	<form id="{id}-pin" class="modal-form" onsubmit={submitPin}>
		<div class="modal-badge-row">
			<span class="cookie-badge"><IconLockKey aria-hidden="true" /></span>
			<span class="badge-hint">{m.onboarding_protection_pin_body()}</span>
		</div>

		<PinField label={m.onboarding_protection_pin_title()} bind:value={pinFirst} autofocus />
		<PinField
			label={m.onboarding_protection_pin_confirm()}
			bind:value={pinConfirm}
			error={pinError}
		/>
	</form>

	{#snippet footer()}
		<Button
			type="submit"
			form="{id}-pin"
			variant="solid"
			disabled={pinFirst.length < PIN_MIN || pinConfirm.length < PIN_MIN}
		>
			{m.onboarding_continue()}
		</Button>
	{/snippet}
</Overlay>

<style>
	.modal-form {
		display: grid;
		gap: 16px;
	}

	.modal-badge-row {
		display: flex;
		align-items: center;
		gap: 12px;
	}

	.cookie-badge {
		display: grid;
		place-items: center;
		inline-size: 44px;
		block-size: 44px;
		flex-shrink: 0;
		border-radius: var(--r-md);
		background: var(--container);
		color: var(--accent-text);
		box-shadow: var(--inner-light);
	}

	.cookie-badge :global(svg) {
		inline-size: 22px;
		block-size: 22px;
	}

	.badge-hint {
		color: var(--text-muted);
		font: var(--type-meta);
		text-wrap: pretty;
	}

	.email-wrap,
	.pw-wrap {
		display: grid;
		gap: 8px;
	}

	/* Leave room for the recovery link's 12px touch padding. */
	.pw-wrap {
		gap: 16px;
	}

	.forgot-link {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-self: end;
		padding: 0;
		border: 0;
		border-radius: var(--r-2xs);
		background: none;
		color: var(--accent-text);
		font: var(--type-meta);
		font-weight: 500;
		cursor: pointer;
	}

	.forgot-link::after {
		content: '';
		position: absolute;
		inset: -12px -6px;
	}

	@media (hover: hover) {
		.forgot-link:hover:not(:disabled) {
			text-decoration: underline;
			text-underline-offset: 3px;
		}
	}

	.forgot-link:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.forgot-link:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}

	.domain-suffix {
		padding-inline: 2px 6px;
		color: var(--text-subtle);
		font: var(--type-body);
		white-space: nowrap;
		user-select: none;
		cursor: text;
	}

	@media (pointer: fine) {
		.domain-suffix {
			font-size: 0.9375rem;
		}
	}

	.email-pill {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 10px 14px;
		border-radius: var(--r-md);
		background: var(--surface-sunken);
		font: var(--type-ui-strong);
		overflow-wrap: anywhere;
	}

	.email-pill :global(svg) {
		flex-shrink: 0;
		color: var(--text-muted);
	}

	.muted-copy {
		margin: 0;
		color: var(--text-muted);
		font: var(--type-ui);
		font-weight: 400;
		text-wrap: pretty;
	}

	.center-state,
	.error-sheet {
		display: grid;
		justify-items: center;
		gap: 14px;
		padding: 20px 8px;
		text-align: center;
	}

	.error-sheet h3,
	.center-state h3 {
		margin: 0;
		font: var(--type-title-m);
	}

	.error-sheet p,
	.center-state p {
		margin: 0;
		max-inline-size: 38ch;
		/* A long address, at a large text size. */
		overflow-wrap: anywhere;
		color: var(--text-muted);
		font: var(--type-ui);
		font-weight: 400;
		text-wrap: pretty;
	}

	.error-badge,
	.ok-badge {
		display: grid;
		place-items: center;
		inline-size: 56px;
		block-size: 56px;
		border-radius: 20px;
	}

	.error-badge {
		background: var(--danger-container);
		color: var(--on-danger-container);
	}

	.ok-badge {
		background: var(--success-container);
		color: var(--on-success-container);
	}

	.error-badge :global(svg),
	.ok-badge :global(svg) {
		inline-size: 28px;
		block-size: 28px;
	}
</style>
