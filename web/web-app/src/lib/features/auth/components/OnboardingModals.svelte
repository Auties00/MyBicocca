<script lang="ts">
	import { onDestroy } from 'svelte';
	import IconAt from '~icons/ph/at';
	import IconCheck from '~icons/ph/check-bold';
	import IconEnvelopeSimple from '~icons/ph/envelope-simple';
	import IconForkKnife from '~icons/ph/fork-knife';
	import IconGraduationCap from '~icons/ph/graduation-cap';
	import IconLockKey from '~icons/ph/lock-key';
	import IconPaperPlaneTilt from '~icons/ph/paper-plane-tilt';
	import IconShieldWarning from '~icons/ph/shield-warning';
	import SignUpDialog from '#lib/features/mensa/components/SignUpDialog.svelte';
	import PinField from '#lib/features/settings/components/security/PinField.svelte';
	import { PIN_MIN } from '#lib/features/settings/lock/pin.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Checkbox from '#lib/ui/Checkbox.svelte';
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

	let pinFirst = $state('');
	let pinConfirm = $state('');
	let pinError = $state<string>();
	let esse3EmailInput = $state<HTMLInputElement>();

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

	const esse3FailureCopy = $derived.by(() => {
		switch (esse3SheetFailure) {
			case 'already_signed_in':
				return m.onboarding_error_esse3_already_signed_in();
			case 'timeout':
				return m.auth_error_timeout();
			case 'no_connection':
				return m.common_error_offline();
			default:
				return m.onboarding_error_esse3_unknown();
		}
	});
	const elearningErrorCopy = $derived.by(() => {
		switch (flow.elearningError) {
			case null:
			case '':
			case 'unknown':
			case 'bad_credentials':
			case 'already_signed_in':
				return m.onboarding_error_elearning_unknown();
			case 'timeout':
				return m.auth_error_timeout();
			case 'no_connection':
				return m.common_error_offline();
			default:
				return flow.elearningError;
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
			<div class="error-actions">
				<Button variant="tonal" onclick={() => (flow.esse3Failure = null)}>
					{m.onboarding_back()}
				</Button>
				{#if esse3SheetFailure !== 'already_signed_in'}
					<Button variant="solid" onclick={() => void flow.submitEsse3()}>
						{m.onboarding_error_retry()}
					</Button>
				{/if}
			</div>
		</div>
	{:else}
		<form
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
					spellcheck={false}
					readonly={flow.esse3Status === 'loading'}
					error={flow.esse3EmailInvalid ? m.onboarding_esse3_email_error() : undefined}
					bind:input={esse3EmailInput}
					bind:value={flow.esse3Email}
					oninput={() => {
						flow.esse3EmailInvalid = false;
						if (flow.esse3Failure === 'bad_credentials') flow.esse3Failure = null;
					}}
				>
					{#snippet trailing()}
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

			<Checkbox
				bind:checked={flow.esse3Remember}
				label={m.onboarding_esse3_remember()}
				disabled={flow.esse3Status === 'loading'}
			/>

			<Button
				type="submit"
				variant="solid"
				size="lg"
				full
				loading={flow.esse3Status === 'loading'}
				disabled={!flow.esse3Email.trim() || !flow.esse3Password}
			>
				{m.onboarding_esse3_cta()}
			</Button>
		</form>
	{/if}
</Overlay>

<!-- 2. Moodle SSO Modal (Dedicated separate-tab login: local web+mybicocca or remote DOM mirror) -->
<Overlay
	bind:open={flow.moodleModalOpen}
	title={m.onboarding_elearning_modal_title()}
	size="sm"
	dismissible={flow.elearningStatus !== 'loading'}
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
				<h3>{m.onboarding_error_elearning_title()}</h3>
				<p>{elearningErrorCopy}</p>
				<div class="error-actions">
					<Button variant="tonal" onclick={() => (flow.moodleModalOpen = false)}>
						{m.onboarding_close()}
					</Button>
					<Button variant="solid" onclick={() => flow.openMoodleAuth()}>
						{m.onboarding_error_retry()}
					</Button>
				</div>
			</div>
		{:else}
			<MoodleAuthFlow
				initialPopup={flow.moodlePopup}
				onauthenticated={async (tokens) => {
					await flow.completeElearning(tokens);
				}}
				onerror={(message) => {
					flow.moodlePopup = null;
					flow.elearningError = message;
				}}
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
				<Button
					variant="solid"
					onclick={() => {
						flow.affluencesModalOpen = false;
						if (flow.step === 'affluences') flow.next();
					}}
				>
					{m.onboarding_continue()}
				</Button>
			</div>
		{:else}
			<div class="email-pill">
				<IconAt aria-hidden="true" />
				<span translate="no">{flow.normalizedEmail || '—'}</span>
			</div>

			{#if flow.affluencesError}
				<Banner tone="danger" role="alert" message={flow.affluencesError} />
			{/if}
			{#if flow.affluencesNotOpened}
				<Banner tone="warning" role="status" message={m.onboarding_error_link_not_opened_body()} />
			{/if}

			{#if flow.affluencesStatus === 'awaiting_action'}
				<p class="muted-copy">{m.library_link_sent()}</p>
				<Button
					variant="solid"
					size="lg"
					full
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
				<Button
					variant="ghost"
					full
					icon={IconPaperPlaneTilt}
					onclick={() => void flow.sendAffluencesLink()}
				>
					{m.library_resend()}
				</Button>
			{:else}
				<p class="muted-copy">{m.library_will_send_link()}</p>
				<Button
					variant="solid"
					size="lg"
					full
					icon={IconPaperPlaneTilt}
					loading={flow.affluencesStatus === 'loading'}
					disabled={!flow.normalizedEmail}
					onclick={() => void flow.sendAffluencesLink()}
				>
					{m.onboarding_affluences_send_cta()}
				</Button>
			{/if}
		{/if}
	</div>
</Overlay>

<!-- 4. Mensa (Fresh & Natural) Login Modal -->
<Overlay
	bind:open={flow.mensaModalOpen}
	title={m.onboarding_service_mensa()}
	size="sm"
	dismissible={flow.mensaStatus !== 'loading'}
>
	<form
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
			oninput={(e) => {
				flow.mensaEmail = e.currentTarget.value;
				flow.mensaBadCredentials = false;
			}}
		/>

		<PasswordField
			label={m.onboarding_mensa_password_label()}
			autocomplete="current-password"
			readonly={flow.mensaStatus === 'loading'}
			bind:value={flow.mensaPassword}
			oninput={() => {
				flow.mensaBadCredentials = false;
			}}
		/>

		<Button
			type="submit"
			variant="solid"
			size="lg"
			full
			loading={flow.mensaStatus === 'loading'}
			disabled={!flow.effectiveMensaEmail || !flow.mensaPassword}
		>
			{m.onboarding_mensa_cta()}
		</Button>

		<Button
			variant="ghost"
			full
			disabled={flow.mensaStatus === 'loading'}
			onclick={() => {
				flow.mensaModalOpen = false;
				flow.mensaSignUpOpen = true;
			}}
		>
			{m.onboarding_mensa_create_account()}
		</Button>
	</form>
</Overlay>

<SignUpDialog
	bind:open={flow.mensaSignUpOpen}
	defaultUsername={flow.effectiveMensaEmail}
	onactivated={async (email, password) => {
		flow.mensaEmail = email;
		await flow.submitMensa(email, password);
	}}
/>

<!-- 5. Browser PIN Setup Modal (Account Protection Step) -->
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
	<form class="modal-form" onsubmit={submitPin}>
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
		<Button
			type="submit"
			variant="solid"
			size="lg"
			full
			disabled={pinFirst.length < PIN_MIN || pinConfirm.length < PIN_MIN}
		>
			{m.onboarding_continue()}
		</Button>
	</form>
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

	.error-actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 8px;
		inline-size: 100%;
		margin-top: 4px;
	}
</style>
