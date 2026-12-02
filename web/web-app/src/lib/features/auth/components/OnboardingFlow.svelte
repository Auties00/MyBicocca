<script lang="ts">
	import { untrack } from 'svelte';
	import IconArrowRight from '~icons/ph/arrow-right';
	import IconBookOpen from '~icons/ph/book-open-text';
	import IconCaretDown from '~icons/ph/caret-down';
	import IconCheck from '~icons/ph/check-bold';
	import IconForkKnife from '~icons/ph/fork-knife';
	import IconGraduationCap from '~icons/ph/graduation-cap';
	import IconLockKey from '~icons/ph/lock-key';
	import IconSignIn from '~icons/ph/sign-in';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import ChoiceCard from '#lib/features/settings/components/ChoiceCard.svelte';
	import ThemePreview from '#lib/features/settings/components/appearance/ThemePreview.svelte';
	import { modeLabels, paletteNames } from '#lib/features/settings/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import { haptics } from '#lib/ui/haptics.svelte.ts';
	import PasswordField from '#lib/ui/PasswordField.svelte';
	import SegmentedControl from '#lib/ui/SegmentedControl.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import {
		palettes,
		theme,
		themeModes,
		type Palette,
		type ThemeMode
	} from '#lib/ui/theme.svelte.ts';
	import Wordmark from '#lib/ui/Wordmark.svelte';
	import {
		OnboardingController,
		PROTECTION_TIMEOUT_OPTIONS,
		type OnboardingMode
	} from '../onboarding.svelte.ts';
	import OnboardingChrome from './OnboardingChrome.svelte';
	import OnboardingModals from './OnboardingModals.svelte';
	import OnboardingPreviewScenes from './OnboardingPreviewScenes.svelte';

	interface Props {
		mode: OnboardingMode;
		onclose?: () => void;
	}

	let { mode, onclose }: Props = $props();

	const flow = new OnboardingController(untrack(() => mode));

	let online = $state(typeof navigator === 'undefined' ? true : navigator.onLine);
	let handoffActive = $state(false);
	let expandedOptional = $state<'affluences' | 'mensa' | null>('affluences');

	const segmentFills = $derived(flow.trackedSteps.map((_, idx) => flow.segmentFill(idx)));
	const isTourMode = $derived(mode === 'first_launch');
	const showTopBar = $derived(flow.step !== 'welcome' || Boolean(onclose));

	const themeModeOptions = $derived(
		themeModes.map((value) => ({ value, label: modeLabels[value]() }))
	);

	const timeoutOptions = $derived(
		PROTECTION_TIMEOUT_OPTIONS.map((minutes) => ({
			value: String(minutes),
			label:
				minutes === 0
					? m.onboarding_protection_timeout_now()
					: m.onboarding_protection_timeout_minutes({ minutes })
		}))
	);

	function pickPalette(palette: Palette, el: HTMLElement) {
		haptics.tap();
		theme.set({ palette }, el);
	}

	function pickMode(nextMode: ThemeMode, event: Event & { currentTarget: HTMLInputElement }) {
		theme.set({ mode: nextMode }, event.currentTarget.closest('label') ?? event.currentTarget);
	}

	async function enterApp() {
		if (flow.committing || handoffActive) return;
		if (mode === 'first_launch') {
			handoffActive = true;
			const minHold = new Promise((r) => setTimeout(r, 750));
			const [result] = await Promise.all([flow.commit(), minHold]);
			if (!result.ok) {
				handoffActive = false;
				return;
			}
			await goto(result.needsCareerPick ? resolve('login/career') : resolve('calendar'), {
				replace: true
			});
		} else {
			const result = await flow.commit();
			if (!result.ok) return;
			await goto(result.needsCareerPick ? resolve('login/career') : resolve('calendar'), {
				replace: true
			});
		}
	}
</script>

<svelte:window bind:online />

<main id="main" class={['onboarding', { 'is-add': !isTourMode }]}>
	<OnboardingChrome
		variant="topbar"
		topbar={{
			visible: showTopBar,
			canGoBack: flow.canGoBack,
			showWordmark: flow.step === 'welcome',
			showLanguage: flow.step === 'welcome',
			segmentFills,
			disabled: flow.hasInFlightWork || handoffActive,
			onback: () => flow.back(),
			onclose
		}}
	/>

	<div class="stage">
		{#if flow.step === 'optional_services'}
			<!-- AddAccount Step 3: Carta Surface Card with Expandable Services -->
			<section class="card-shell">
				<header class="card-head-block">
					<h1 class="step-title" tabindex="-1">{m.onboarding_optional_title()}</h1>
					<p class="step-body">{m.onboarding_optional_body()}</p>
				</header>

				{#if flow.commitError}
					<Banner tone="danger" role="alert" message={flow.commitError} />
				{/if}

				<div class="service-list">
					<section class={['service-item', { connected: flow.affluencesStatus === 'connected' }]}>
						<button
							type="button"
							class="service-trigger"
							aria-expanded={expandedOptional === 'affluences'}
							onclick={() =>
								(expandedOptional = expandedOptional === 'affluences' ? null : 'affluences')}
						>
							<span class={['svc-badge', { done: flow.affluencesStatus === 'connected' }]}>
								{#if flow.affluencesStatus === 'connected'}
									<IconCheck aria-hidden="true" />
								{:else}
									<IconBookOpen aria-hidden="true" />
								{/if}
							</span>
							<span class="svc-meta">
								<strong>{m.onboarding_service_affluences()}</strong>
								<small>
									{flow.affluencesStatus === 'connected'
										? m.onboarding_affluences_connected()
										: flow.normalizedEmail}
								</small>
							</span>
							<span class={['caret', { open: expandedOptional === 'affluences' }]}>
								<IconCaretDown aria-hidden="true" />
							</span>
						</button>
						{#if expandedOptional === 'affluences' && flow.affluencesStatus !== 'connected'}
							<div class="service-panel">
								{#if flow.affluencesError}
									<Banner tone="danger" message={flow.affluencesError} />
								{/if}
								{#if flow.affluencesNotOpened}
									<Banner tone="warning" message={m.onboarding_error_link_not_opened_body()} />
								{/if}
								<Button
									variant="solid"
									full
									loading={flow.affluencesStatus === 'loading'}
									onclick={() =>
										flow.affluencesStatus === 'awaiting_action'
											? void flow.verifyAffluencesLink(false)
											: void flow.sendAffluencesLink()}
								>
									{flow.affluencesStatus === 'awaiting_action'
										? m.onboarding_affluences_verify_cta()
										: m.onboarding_affluences_send_cta()}
								</Button>
							</div>
						{/if}
					</section>

					<section class={['service-item', { connected: flow.mensaStatus === 'connected' }]}>
						<button
							type="button"
							class="service-trigger"
							aria-expanded={expandedOptional === 'mensa'}
							onclick={() => (expandedOptional = expandedOptional === 'mensa' ? null : 'mensa')}
						>
							<span class={['svc-badge', { done: flow.mensaStatus === 'connected' }]}>
								{#if flow.mensaStatus === 'connected'}
									<IconCheck aria-hidden="true" />
								{:else}
									<IconForkKnife aria-hidden="true" />
								{/if}
							</span>
							<span class="svc-meta">
								<strong>{m.onboarding_service_mensa()}</strong>
								<small>
									{flow.mensaStatus === 'connected'
										? m.onboarding_mensa_connected()
										: m.onboarding_mensa_open_cta()}
								</small>
							</span>
							<span class={['caret', { open: expandedOptional === 'mensa' }]}>
								<IconCaretDown aria-hidden="true" />
							</span>
						</button>
						{#if expandedOptional === 'mensa' && flow.mensaStatus !== 'connected'}
							<form
								class="service-panel"
								onsubmit={(e) => {
									e.preventDefault();
									void flow.submitMensa();
								}}
							>
								{#if flow.mensaBadCredentials}
									<Banner tone="danger" message={m.onboarding_error_mensa_credentials_body()} />
								{:else if flow.mensaError}
									<Banner tone="danger" message={flow.mensaError} />
								{/if}
								<TextField
									label={m.onboarding_mensa_email_label()}
									type="email"
									value={flow.mensaEmail || flow.normalizedEmail}
									oninput={(e) => (flow.mensaEmail = e.currentTarget.value)}
								/>
								<PasswordField
									label={m.onboarding_mensa_password_label()}
									bind:value={flow.mensaPassword}
								/>
								<Button
									type="submit"
									variant="solid"
									full
									loading={flow.mensaStatus === 'loading'}
									disabled={!flow.effectiveMensaEmail || !flow.mensaPassword}
								>
									{m.onboarding_mensa_cta()}
								</Button>
							</form>
						{/if}
					</section>
				</div>

				<OnboardingChrome
					variant="dock"
					dock={{
						primaryLabel: m.onboarding_optional_finish_cta(),
						primaryIcon: IconCheck,
						primaryLoading: flow.committing,
						onprimary: () => void enterApp()
					}}
				/>
			</section>
		{:else if !isTourMode}
			<!-- AddAccount Steps 1–2: Centered Carta Surface Card (matches CareerPicker.svelte) -->
			<section class="card-shell">
				{#if flow.step === 'esse3'}
					<OnboardingPreviewScenes scene="esse3" iconOnly />
					<header class="card-head-block">
						<h1 class="step-title" tabindex="-1">{m.onboarding_esse3_title()}</h1>
						<p class="step-body">{m.onboarding_esse3_body()}</p>
					</header>
					<OnboardingChrome
						variant="dock"
						dock={{
							primaryLabel: m.onboarding_esse3_open_cta(),
							primaryIcon: IconGraduationCap,
							onprimary: () => {
								flow.esse3Failure = null;
								flow.esse3ModalOpen = true;
							}
						}}
					/>
				{:else if flow.step === 'elearning'}
					<OnboardingPreviewScenes scene="elearning" iconOnly />
					<header class="card-head-block">
						<h1 class="step-title" tabindex="-1">{m.onboarding_elearning_title()}</h1>
						<p class="step-body">{m.onboarding_elearning_body()}</p>
					</header>
					{#if !online}
						<Banner tone="warning" message={m.common_error_offline()} />
					{/if}
					<OnboardingChrome
						variant="dock"
						dock={{
							primaryLabel: m.onboarding_elearning_cta(),
							primaryTrailingIcon: IconArrowRight,
							primaryDisabled: !online,
							primaryLoading: flow.elearningStatus === 'loading',
							onprimary: () => {
								flow.elearningError = null;
								flow.moodleModalOpen = true;
							}
						}}
					/>
				{/if}
			</section>
		{:else}
			<!-- First-Launch Editorial Carta Layout (Adaptive across Mobile, Tablet, Desktop) -->
			<div class={['editorial-step', { 'is-theme': flow.step === 'theme' }]}>
				<div class="preview-pane">
					{#if flow.step === 'theme'}
						<div class="palette-cards" role="radiogroup" aria-label={m.shell_palette_colors()}>
							{#each palettes as palette (palette)}
								<ChoiceCard
									name="onboarding-palette"
									value={palette}
									checked={theme.palette === palette}
									label={paletteNames[palette]}
									translateLabel={false}
									onselect={(value, card) => pickPalette(value, card)}
								>
									{#snippet preview()}
										<ThemePreview {palette} scheme={theme.resolved} />
									{/snippet}
								</ChoiceCard>
							{/each}
						</div>
					{:else if flow.step === 'welcome'}
						<OnboardingPreviewScenes scene="welcome" />
					{:else if flow.step === 'esse3'}
						<OnboardingPreviewScenes scene="esse3" />
					{:else if flow.step === 'elearning'}
						<OnboardingPreviewScenes scene="elearning" />
					{:else if flow.step === 'affluences'}
						<OnboardingPreviewScenes scene="affluences" />
					{:else if flow.step === 'mensa'}
						<OnboardingPreviewScenes scene="mensa" />
					{:else if flow.step === 'protection'}
						<OnboardingPreviewScenes scene="protection" />
					{:else if flow.step === 'complete'}
						<OnboardingPreviewScenes scene="complete" />
					{/if}
				</div>

				<div class="copy-pane">
					<div class="copy-stack">
						{#if flow.step === 'welcome'}
							<h1 class="display-title" tabindex="-1">{m.onboarding_welcome_headline()}</h1>
							<p class="step-body">{m.onboarding_welcome_body()}</p>
						{:else if flow.step === 'theme'}
							<h1 class="step-title" tabindex="-1">{m.onboarding_theme_title()}</h1>
							<p class="step-body">{m.onboarding_theme_body()}</p>
							<div class="inline-control">
								<SegmentedControl
									label={m.shell_theme_label()}
									options={themeModeOptions}
									value={theme.mode}
									full
									onchange={(value, event) => pickMode(value, event)}
								/>
							</div>
						{:else if flow.step === 'esse3'}
							<h1 class="step-title" tabindex="-1">{m.onboarding_esse3_title()}</h1>
							<p class="step-body">{m.onboarding_esse3_body()}</p>
						{:else if flow.step === 'elearning'}
							<h1 class="step-title" tabindex="-1">{m.onboarding_elearning_title()}</h1>
							<p class="step-body">{m.onboarding_elearning_body()}</p>
							{#if !online}
								<Banner tone="warning" message={m.common_error_offline()} />
							{/if}
						{:else if flow.step === 'affluences'}
							<h1 class="step-title" tabindex="-1">{m.onboarding_affluences_title()}</h1>
							<p class="step-body">{m.onboarding_affluences_body()}</p>
						{:else if flow.step === 'mensa'}
							<h1 class="step-title" tabindex="-1">{m.onboarding_mensa_title()}</h1>
							<p class="step-body">{m.onboarding_mensa_body()}</p>
						{:else if flow.step === 'protection'}
							{#if flow.protectionStage === 'ask_lock'}
								<h1 class="step-title" tabindex="-1">{m.onboarding_protection_lock_title()}</h1>
								<p class="step-body">{m.onboarding_protection_lock_body()}</p>
							{:else}
								<h1 class="step-title" tabindex="-1">{m.onboarding_protection_timeout_title()}</h1>
								<p class="step-body">{m.onboarding_protection_timeout_body()}</p>
								<div class="inline-control">
									<SegmentedControl
										label={m.onboarding_protection_timeout_title()}
										options={timeoutOptions}
										value={String(flow.protectionTimeout)}
										full
										onchange={(value) => {
											const picked = PROTECTION_TIMEOUT_OPTIONS.find(
												(minutes) => String(minutes) === value
											);
											if (picked !== undefined) flow.protectionTimeout = picked;
										}}
									/>
								</div>
							{/if}
						{:else if flow.step === 'complete'}
							<h1 class="step-title" tabindex="-1">{m.onboarding_complete_title()}</h1>
							<p class="step-body">{m.onboarding_complete_feedback_note()}</p>
							{#if flow.commitError}
								<Banner tone="danger" role="alert" message={flow.commitError} />
							{/if}
						{/if}
					</div>

					<div class="dock-wrap">
						{#if flow.step === 'welcome'}
							<OnboardingChrome
								variant="dock"
								dock={{
									primaryLabel: m.onboarding_welcome_cta(),
									primaryTrailingIcon: IconArrowRight,
									onprimary: () => flow.next()
								}}
							/>
						{:else if flow.step === 'theme'}
							<OnboardingChrome
								variant="dock"
								dock={{
									primaryLabel: m.onboarding_continue(),
									primaryTrailingIcon: IconArrowRight,
									onprimary: () => flow.next()
								}}
							/>
						{:else if flow.step === 'esse3'}
							<OnboardingChrome
								variant="dock"
								dock={{
									primaryLabel: m.onboarding_esse3_open_cta(),
									primaryIcon: IconGraduationCap,
									onprimary: () => {
										flow.esse3Failure = null;
										flow.esse3ModalOpen = true;
									}
								}}
							/>
						{:else if flow.step === 'elearning'}
							<OnboardingChrome
								variant="dock"
								dock={{
									primaryLabel: m.onboarding_elearning_cta(),
									primaryTrailingIcon: IconArrowRight,
									primaryDisabled: !online,
									primaryLoading: flow.elearningStatus === 'loading',
									onprimary: () => {
										flow.elearningError = null;
										flow.moodleModalOpen = true;
									}
								}}
							/>
						{:else if flow.step === 'affluences'}
							<OnboardingChrome
								variant="dock"
								dock={{
									primaryLabel: m.onboarding_affluences_open_cta(),
									primaryIcon: IconBookOpen,
									onprimary: () => {
										flow.affluencesError = null;
										flow.affluencesModalOpen = true;
									},
									secondaryLabel: m.onboarding_maybe_later(),
									onsecondary: () => flow.skipAffluences()
								}}
							/>
						{:else if flow.step === 'mensa'}
							<OnboardingChrome
								variant="dock"
								dock={{
									primaryLabel: m.onboarding_mensa_open_cta(),
									primaryIcon: IconForkKnife,
									onprimary: () => {
										flow.mensaError = null;
										flow.mensaBadCredentials = false;
										flow.mensaModalOpen = true;
									},
									secondaryLabel: m.onboarding_maybe_later(),
									onsecondary: () => flow.skipMensa()
								}}
							/>
						{:else if flow.step === 'protection'}
							{#if flow.protectionStage === 'ask_lock'}
								<OnboardingChrome
									variant="dock"
									dock={{
										primaryLabel: m.onboarding_protection_lock_enable(),
										primaryIcon: IconLockKey,
										onprimary: () => (flow.pinModalOpen = true),
										secondaryLabel: m.onboarding_protection_lock_skip(),
										onsecondary: () => flow.skipProtection()
									}}
								/>
							{:else}
								<OnboardingChrome
									variant="dock"
									dock={{
										primaryLabel: m.onboarding_continue(),
										primaryTrailingIcon: IconArrowRight,
										onprimary: () => flow.finishProtectionTimeout()
									}}
								/>
							{/if}
						{:else if flow.step === 'complete'}
							<OnboardingChrome
								variant="dock"
								dock={{
									primaryLabel: m.onboarding_complete_cta(),
									primaryIcon: IconSignIn,
									primaryLoading: flow.committing,
									onprimary: () => void enterApp()
								}}
							/>
						{/if}
					</div>
				</div>
			</div>
		{/if}
	</div>
</main>

<OnboardingModals {flow} />

{#if handoffActive}
	<div class="handoff-overlay" aria-hidden="true">
		<div class="handoff-mark">
			<Wordmark size={36} />
		</div>
	</div>
{/if}

<style>
	.onboarding {
		display: flex;
		flex-direction: column;
		min-block-size: 100dvh;
		background: var(--bg);
		color: var(--text);
		padding-block-start: var(--safe-top);
	}

	.stage {
		flex: 1;
		display: grid;
		align-items: center;
		inline-size: 100%;
		padding: 12px var(--gutter) calc(20px + var(--safe-bottom));
	}

	/* Mobile (< 600px): vertical Carta flow with mobile web preview on top, copy + actions below */
	.editorial-step {
		display: grid;
		grid-template-rows: minmax(0, 1fr) auto;
		gap: 20px;
		inline-size: 100%;
		max-inline-size: 460px;
		margin-inline: auto;
	}

	.preview-pane {
		display: grid;
		place-items: center;
		min-inline-size: 0;
		min-block-size: 0;
	}

	.copy-pane {
		display: grid;
		gap: 20px;
		align-content: start;
	}

	.copy-stack {
		display: grid;
		gap: 10px;
		justify-items: start;
		text-align: start;
	}

	.display-title {
		margin: 0;
		font: var(--type-display-m);
		letter-spacing: var(--track-display-m);
		white-space: pre-line;
		text-wrap: balance;
		outline: none;
	}

	.step-title {
		margin: 0;
		font: var(--type-title-l);
		letter-spacing: var(--track-title-l);
		text-wrap: balance;
		outline: none;
	}

	.step-body {
		margin: 0;
		max-inline-size: 46ch;
		color: var(--text-muted);
		font: var(--type-body);
		text-wrap: pretty;
	}

	.inline-control {
		inline-size: 100%;
		max-inline-size: 380px;
		margin-block-start: 6px;
	}

	.dock-wrap {
		inline-size: 100%;
	}

	/* Theme Step: ChoiceCard grid using real ThemePreview */
	.palette-cards {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 8px;
		inline-size: 100%;
		max-inline-size: 560px;
	}

	/* AddAccount Carta Surface Card (matches CareerPicker.svelte) */
	.card-shell {
		display: grid;
		gap: 20px;
		justify-items: start;
		inline-size: 100%;
		max-inline-size: 520px;
		margin-inline: auto;
	}

	.card-head-block {
		display: grid;
		gap: 8px;
	}

	.service-list {
		display: grid;
		gap: 10px;
		inline-size: 100%;
	}

	.service-item {
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1);
		overflow: hidden;
	}

	.service-trigger {
		display: flex;
		align-items: center;
		gap: 12px;
		inline-size: 100%;
		padding: 14px 16px;
		text-align: start;
	}

	.svc-badge {
		display: grid;
		place-items: center;
		inline-size: 40px;
		block-size: 40px;
		flex-shrink: 0;
		border-radius: var(--r-md);
		background: var(--container);
		color: var(--accent-text);
	}

	.svc-badge.done {
		background: var(--success-container);
		color: var(--on-success-container);
	}

	.svc-meta {
		flex: 1;
		display: grid;
		gap: 2px;
		min-inline-size: 0;
	}

	.svc-meta strong {
		font: var(--type-row-title);
	}

	.svc-meta small {
		color: var(--text-muted);
		font: var(--type-meta);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.caret {
		color: var(--text-muted);
		transition: transform var(--dur-base) var(--ease-out);
	}

	.caret.open {
		transform: rotate(180deg);
	}

	.service-panel {
		display: grid;
		gap: 12px;
		padding: 0 16px 16px;
	}

	/* Tablet (600px–959px): centered spacious editorial column with adaptive wide web window preview */
	@media (width >= 600px) {
		.card-shell {
			padding: 36px 32px 28px;
			border-radius: var(--r-xl);
			background: var(--surface);
			box-shadow: var(--elev-3), var(--inner-light);
		}

		.editorial-step {
			max-inline-size: 660px;
			gap: 28px;
		}

		.palette-cards {
			gap: 14px;
			max-inline-size: 640px;
		}
	}

	/* Desktop (>= 960px): editorial 2-column Carta layout (copy left, live web-window preview right) */
	@media (width >= 960px) {
		.editorial-step {
			grid-template-rows: auto;
			grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.15fr);
			align-items: center;
			gap: clamp(36px, 5vw, 72px);
			max-inline-size: 1120px;
		}

		.copy-pane {
			order: 1;
			gap: 26px;
		}

		.preview-pane {
			order: 2;
		}

		.is-theme {
			grid-template-columns: minmax(0, 0.78fr) minmax(0, 1.22fr);
		}

		.palette-cards {
			max-inline-size: none;
			gap: 12px;
		}
	}

	.handoff-overlay {
		position: fixed;
		inset: 0;
		z-index: 90;
		display: grid;
		place-items: center;
		background: var(--bg);
		animation: handoff-in 240ms var(--ease-out) both;
	}

	.handoff-mark {
		animation: handoff-pop 420ms var(--spring-pop) both;
	}

	@keyframes handoff-in {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}

	@keyframes handoff-pop {
		from {
			opacity: 0;
			transform: scale(0.92);
		}
		to {
			opacity: 1;
			transform: none;
		}
	}
</style>
