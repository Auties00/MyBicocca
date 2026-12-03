<script lang="ts">
	import { onDestroy, onMount, untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import IconArrowRight from '~icons/ph/arrow-right';
	import IconBookOpen from '~icons/ph/book-open-text';
	import IconCaretDown from '~icons/ph/caret-down';
	import IconCheck from '~icons/ph/check-bold';
	import IconForkKnife from '~icons/ph/fork-knife';
	import IconGraduationCap from '~icons/ph/graduation-cap';
	import IconLockKey from '~icons/ph/lock-key';
	import IconSignIn from '~icons/ph/sign-in';
	import IconStudent from '~icons/ph/student';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { prewarmRemoteMoodleBrowser } from '#lib/api/auth/moodleAuth.ts';
	import { isOpen } from '#lib/data/account.ts';
	import CourseSelection from '#lib/features/courseSelection/components/CourseSelection.svelte';
	import ElearningCourses from '#lib/features/courseSelection/components/ElearningCourses.svelte';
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
		type OnboardingMode,
		type OnboardingStep
	} from '../onboarding.svelte.ts';
	import CareerOption from './CareerOption.svelte';
	import OnboardingChrome from './OnboardingChrome.svelte';
	import OnboardingModals from './OnboardingModals.svelte';
	import OnboardingPreviewScenes, { type PreviewSceneKind } from './OnboardingPreviewScenes.svelte';

	interface Props {
		mode: OnboardingMode;
		onclose?: () => void;
	}

	let { mode, onclose }: Props = $props();

	const id = $props.id();
	const flow = new OnboardingController(untrack(() => mode));
	onDestroy(() => flow.dispose());

	let online = $state(typeof navigator === 'undefined' ? true : navigator.onLine);
	let handoffActive = $state(false);
	let expandedOptional = $state<'affluences' | 'mensa' | null>('mensa');

	// Surface an error redirected back from `/login/moodle-remote` when a browser could not close the tab.
	onMount(() => {
		const url = new URL(window.location.href);
		const redirectedError = url.searchParams.get('elearning_error');
		if (redirectedError) {
			url.searchParams.delete('elearning_error');
			history.replaceState(history.state, '', url.pathname + url.search + url.hash);
			flow.elearningError = redirectedError;
			flow.moodleModalOpen = true;
		}
	});

	// Start warming the remote Chromium container as soon as onboarding begins and keep it warm
	// across steps until E-learning sign-in completes (throttled client-side to once per 25s).
	$effect(() => {
		const needsElearning =
			flow.elearningStatus !== 'connected' &&
			(flow.step === 'welcome' ||
				flow.step === 'theme' ||
				flow.step === 'esse3' ||
				flow.step === 'career' ||
				flow.step === 'courses' ||
				flow.step === 'elearning');
		if (online && needsElearning) {
			prewarmRemoteMoodleBrowser();
		}
	});

	// Ask Affluences for bookings as the Library step opens (once per address).
	$effect(() => {
		if (flow.step === 'affluences' && flow.affluencesBookings === 'unchecked' && online) {
			void flow.checkAffluencesBookings();
		}
	});

	const splitMedia = new MediaQuery(
		'(width >= 1024px), ((width >= 760px) and (orientation: landscape) and (height < 760px))',
		false
	);

	const segmentFills = $derived(flow.trackedSteps.map((_, idx) => flow.segmentFill(idx)));
	const isTourMode = $derived(mode === 'first_launch');
	const isDesktopSplit = $derived(isTourMode && splitMedia.current);
	const showTopBar = $derived(flow.step !== 'welcome' || Boolean(onclose));

	/* The steps that are a list to go through: it scrolls, and takes the preview's room on phones. */
	const isListStep = $derived(
		flow.step === 'career' || flow.step === 'courses' || flow.step === 'elearning_courses'
	);

	const SCENES: Partial<Record<OnboardingStep, PreviewSceneKind>> = {
		optional_services: 'mensa',
		career: 'esse3',
		courses: 'welcome',
		elearning_courses: 'elearning'
	};
	const activeScene = $derived<PreviewSceneKind>(
		SCENES[flow.step] ?? (flow.step as PreviewSceneKind)
	);

	const openCareers = $derived(flow.careers.filter((career) => isOpen(career.status)));
	const endedCareers = $derived(flow.careers.filter((career) => !isOpen(career.status)));
	/* Continue waits for the courses only while they load: a failure never blocks the setup. */
	const coursesPending = $derived(!flow.courses.ready && flow.courses.error === undefined);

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

	const activeTimeoutLabel = $derived(
		flow.step === 'protection' && flow.protectionStage === 'ask_timeout'
			? (timeoutOptions.find((opt) => opt.value === String(flow.protectionTimeout))?.label ??
					undefined)
			: undefined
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

{#snippet topBar(embedded: boolean)}
	<OnboardingChrome
		variant="topbar"
		topbar={{
			visible: showTopBar,
			canGoBack: flow.canGoBack,
			showWordmark: flow.step === 'welcome',
			showLanguage: flow.step === 'welcome',
			segmentFills,
			disabled: flow.hasInFlightWork || handoffActive,
			embedded,
			narrow: !isTourMode,
			onback: () => flow.back(),
			onclose
		}}
	/>
{/snippet}

{#snippet careerOptions(careers: typeof flow.careers)}
	<div class="career-options">
		{#each careers as career (career.id)}
			<CareerOption
				{career}
				name="{id}-career"
				checked={flow.careerId === career.id}
				onselect={() => (flow.careerId = career.id)}
			/>
		{/each}
	</div>
{/snippet}

{#snippet careerStep()}
	<h1 class="step-title" tabindex="-1">{m.courses_career_title()}</h1>
	<p class="step-body">
		{flow.careers.length > 1 ? m.courses_career_body() : m.courses_career_single_body()}
	</p>
	<fieldset class="step-list careers">
		<legend class="sr-only">{m.courses_career_title()}</legend>
		{@render careerOptions(openCareers)}
		{#if endedCareers.length > 0}
			<p class="career-group">{m.auth_career_ended_group()}</p>
			{@render careerOptions(endedCareers)}
		{/if}
	</fieldset>
{/snippet}

{#snippet coursesStep()}
	<h1 class="step-title" tabindex="-1">{m.courses_step_title()}</h1>
	<p class="step-body">{m.courses_step_body()}</p>
	<div class="step-list">
		<CourseSelection controller={flow.courses} onretry={() => void flow.loadCourses()} />
	</div>
{/snippet}

{#snippet elearningCoursesStep()}
	<h1 class="step-title" tabindex="-1">{m.courses_elearning_title()}</h1>
	<p class="step-body">{m.courses_elearning_body()}</p>
	<div class="step-list">
		<ElearningCourses controller={flow.spaces} onretry={() => void flow.loadSpaces()} />
	</div>
{/snippet}

{#snippet listDock()}
	{#if flow.step === 'career'}
		<OnboardingChrome
			variant="dock"
			dock={{
				primaryLabel: m.onboarding_continue(),
				primaryTrailingIcon: IconArrowRight,
				primaryDisabled: flow.careerId === null,
				onprimary: () => flow.confirmCareer()
			}}
		/>
	{:else if flow.step === 'courses'}
		<OnboardingChrome
			variant="dock"
			dock={{
				primaryLabel: m.onboarding_continue(),
				primaryTrailingIcon: IconArrowRight,
				primaryLoading: coursesPending,
				onprimary: () => flow.next()
			}}
		/>
	{:else}
		<OnboardingChrome
			variant="dock"
			dock={{
				primaryLabel: m.onboarding_continue(),
				primaryTrailingIcon: IconArrowRight,
				primaryDisabled: flow.spaces.busy,
				onprimary: () => flow.next()
			}}
		/>
	{/if}
{/snippet}

<main
	id="main"
	class={['onboarding', { 'is-add': !isTourMode, 'is-split': isDesktopSplit }]}
	data-page-fill={isTourMode ? 'viewport' : undefined}
>
	{#if !isDesktopSplit}
		{@render topBar(false)}
	{/if}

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
										: flow.effectiveAffluencesEmail}
								</small>
							</span>
							<span class={['caret', { open: expandedOptional === 'affluences' }]}>
								<IconCaretDown aria-hidden="true" />
							</span>
						</button>
						{#if expandedOptional === 'affluences' && flow.affluencesStatus !== 'connected'}
							<div class="service-panel">
								{#if flow.affluencesNoBookingsEmail}
									<Banner
										tone="info"
										message={m.onboarding_affluences_no_bookings_body({
											email: flow.affluencesNoBookingsEmail
										})}
									/>
								{:else if flow.affluencesError}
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
							onprimary: () => flow.openMoodleAuth()
						}}
					/>
				{:else if isListStep}
					{#if flow.step === 'career'}
						<div class="card-emblem" aria-hidden="true"><IconStudent /></div>
					{:else}
						<OnboardingPreviewScenes
							scene={flow.step === 'courses' ? 'esse3' : 'elearning'}
							iconOnly
						/>
					{/if}
					<div class="card-head-block card-list">
						{#if flow.step === 'career'}
							{@render careerStep()}
						{:else if flow.step === 'courses'}
							{@render coursesStep()}
						{:else}
							{@render elearningCoursesStep()}
						{/if}
					</div>
					<!-- A long list outgrows the screen: Continue stays in reach at its foot. -->
					<div class="card-dock">{@render listDock()}</div>
				{/if}
			</section>
		{:else}
			<!-- First-Launch Adaptive Layout: Mobile Flow / Tablet Editorial / Full-Viewport Desktop Split -->
			<div class={['editorial-step', { 'is-theme': flow.step === 'theme', 'is-list': isListStep }]}>
				<div class="preview-pane">
					<div class="showcase-canvas">
						<OnboardingPreviewScenes scene={activeScene} timeoutLabel={activeTimeoutLabel} />
					</div>
				</div>

				<div class="copy-pane">
					{#if isDesktopSplit}
						<div class="rail-header">
							{@render topBar(true)}
						</div>
					{/if}

					<div class="rail-body">
						<div class="copy-stack">
							{#if flow.step === 'career'}
								{@render careerStep()}
							{:else if flow.step === 'courses'}
								{@render coursesStep()}
							{:else if flow.step === 'elearning_courses'}
								{@render elearningCoursesStep()}
							{:else if flow.step === 'welcome'}
								<h1 class="display-title" tabindex="-1">{m.onboarding_welcome_headline()}</h1>
								<p class="step-body">{m.onboarding_welcome_body()}</p>
							{:else if flow.step === 'theme'}
								<h1 class="step-title" tabindex="-1">{m.onboarding_theme_title()}</h1>
								<p class="step-body">{m.onboarding_theme_body()}</p>
								<div class="theme-controls">
									<div
										class="palette-picker"
										role="radiogroup"
										aria-label={m.shell_palette_colors()}
									>
										{#each palettes as palette (palette)}
											{@const selected = theme.palette === palette}
											<button
												type="button"
												role="radio"
												aria-checked={selected}
												class={['palette-chip', { selected }]}
												onclick={(e) => pickPalette(palette, e.currentTarget)}
											>
												<span
													class="swatch-ring"
													data-palette={palette}
													data-theme={theme.resolved}
													aria-hidden="true"
												>
													<span class="swatch-accent"></span>
													<span class="swatch-container"></span>
												</span>
												<span class="palette-name" translate="no">{paletteNames[palette]}</span>
												{#if selected}
													<span class="palette-check" aria-hidden="true">
														<IconCheck />
													</span>
												{/if}
											</button>
										{/each}
									</div>
									<div class="mode-control">
										<SegmentedControl
											label={m.shell_theme_label()}
											options={themeModeOptions}
											value={theme.mode}
											full
											onchange={(value, event) => pickMode(value, event)}
										/>
									</div>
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
								{#if flow.affluencesBookings === 'none'}
									<div class="nothing-to-link-note">
										<p>
											{m.onboarding_affluences_nothing_to_link({
												email: flow.affluencesCheckedEmail || flow.normalizedEmail
											})}
										</p>
										<Button
											variant="ghost"
											size="sm"
											onclick={() => flow.openAffluencesModal(true)}
										>
											{m.onboarding_affluences_booked_elsewhere()}
										</Button>
									</div>
								{/if}
							{:else if flow.step === 'mensa'}
								<h1 class="step-title" tabindex="-1">{m.onboarding_mensa_title()}</h1>
								<p class="step-body">{m.onboarding_mensa_body()}</p>
							{:else if flow.step === 'protection'}
								{#if flow.protectionStage === 'ask_lock'}
									<h1 class="step-title" tabindex="-1">{m.onboarding_protection_lock_title()}</h1>
									<p class="step-body">{m.onboarding_protection_lock_body()}</p>
								{:else}
									<h1 class="step-title" tabindex="-1">
										{m.onboarding_protection_timeout_title()}
									</h1>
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
							{#if isListStep}
								{@render listDock()}
							{:else if flow.step === 'welcome'}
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
										onprimary: () => flow.openMoodleAuth()
									}}
								/>
							{:else if flow.step === 'affluences'}
								{@const nothingToLink = flow.affluencesBookings === 'none'}
								<OnboardingChrome
									variant="dock"
									dock={{
										primaryLabel: nothingToLink
											? m.onboarding_continue()
											: m.onboarding_affluences_open_cta(),
										primaryIcon: nothingToLink ? undefined : IconBookOpen,
										primaryTrailingIcon: nothingToLink ? IconArrowRight : undefined,
										primaryLoading: flow.affluencesBookings === 'checking',
										onprimary: () =>
											nothingToLink ? flow.skipAffluences() : flow.openAffluencesModal(false),
										secondaryLabel: nothingToLink ? undefined : m.onboarding_maybe_later(),
										onsecondary: nothingToLink ? undefined : () => flow.skipAffluences()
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
		block-size: var(--vv-height, 100dvh);
		min-block-size: var(--vv-height, 100dvh);
		background: var(--bg);
		color: var(--text);
		padding-block-start: var(--safe-top);
		overflow: hidden;
	}

	.onboarding.is-add {
		block-size: auto;
		overflow: visible;
	}

	.stage {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-block-size: 0;
		inline-size: 100%;
		padding: 4px var(--gutter) calc(16px + var(--safe-bottom) + var(--chrome-bottom));
	}

	.onboarding.is-add .stage {
		display: grid;
		align-items: center;
		padding-block: 16px calc(24px + var(--safe-bottom) + var(--chrome-bottom));
	}

	/* --- Mobile (< 600px): full-height vertical flow with real phone preview + thumb-zone actions --- */
	.editorial-step {
		flex: 1;
		display: grid;
		grid-template-rows: minmax(0, 1fr) auto;
		gap: 16px;
		inline-size: 100%;
		max-inline-size: 460px;
		min-block-size: 0;
		margin-inline: auto;
	}

	.preview-pane {
		display: flex;
		min-inline-size: 0;
		min-block-size: 170px;
	}

	.showcase-canvas {
		flex: 1;
		display: grid;
		place-items: center;
		min-inline-size: 0;
		min-block-size: 0;
		padding: 12px;
		border-radius: var(--r-xl);
		background:
			radial-gradient(
				85% 65% at 50% 0%,
				color-mix(in oklch, var(--container) 50%, transparent),
				transparent 72%
			),
			var(--surface-sunken);
		box-shadow: inset 0 0 0 1px var(--hairline);
	}

	.copy-pane {
		display: flex;
		flex-direction: column;
		min-inline-size: 0;
	}

	.rail-body {
		display: grid;
		gap: 16px;
		align-content: start;
	}

	.copy-stack {
		display: grid;
		gap: 8px;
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
		max-inline-size: 400px;
		margin-block-start: 6px;
	}

	.dock-wrap {
		inline-size: 100%;
	}

	/* --- List steps (career, courses, e-learning courses): the list scrolls, the dock stays --- */
	.step-list {
		display: grid;
		gap: 10px;
		inline-size: 100%;
		min-inline-size: 0;
		margin: 0;
		margin-block-start: 8px;
		padding: 0;
		border: 0;
	}

	.career-options {
		display: grid;
		gap: 10px;
	}

	.career-group {
		margin: 10px 0 0;
		color: var(--text-muted);
		font: var(--type-overline);
		letter-spacing: var(--track-overline);
		text-transform: uppercase;
	}

	.editorial-step.is-list {
		grid-template-rows: minmax(0, 1fr);
	}

	.editorial-step.is-list .preview-pane {
		display: none;
	}

	.editorial-step.is-list .copy-pane {
		min-block-size: 0;
	}

	.editorial-step.is-list .rail-body {
		flex: 1;
		grid-template-rows: minmax(0, 1fr) auto;
		min-block-size: 0;
	}

	/* Room around the rows for their focus rings and shadows, which the scroller would clip. */
	.editorial-step.is-list .copy-stack {
		align-content: start;
		justify-items: stretch;
		min-block-size: 0;
		margin: -4px;
		padding: 4px;
		overflow-y: auto;
		overscroll-behavior: contain;
		scrollbar-width: thin;
	}

	/* --- Theme Step Controls: Palette Swatch Cards + Appearance SegmentedControl --- */
	.theme-controls {
		display: grid;
		gap: 10px;
		inline-size: 100%;
		margin-block-start: 4px;
	}

	.palette-picker {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 8px;
		inline-size: 100%;
	}

	.palette-chip {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		min-block-size: 44px;
		padding: 8px 10px;
		border-radius: var(--r-md);
		background: var(--surface);
		color: var(--text);
		box-shadow: inset 0 0 0 1px var(--hairline-strong);
		font: var(--type-ui);
		cursor: pointer;
		transition:
			background-color var(--dur-fast) var(--ease-out),
			box-shadow var(--dur-fast) var(--ease-out),
			transform var(--dur-spring) var(--spring-pop);
	}

	.palette-chip.selected {
		background: var(--container);
		color: var(--on-container);
		box-shadow:
			inset 0 0 0 1.5px var(--accent),
			var(--elev-1);
		font-weight: 600;
	}

	@media (hover: hover) {
		.palette-chip:not(.selected):hover {
			background: var(--surface-hover);
		}
	}

	.palette-chip:active {
		transform: scale(0.97);
	}

	.palette-chip:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}

	.swatch-ring {
		position: relative;
		display: inline-grid;
		grid-template-columns: 1fr 1fr;
		flex-shrink: 0;
		inline-size: 18px;
		block-size: 18px;
		overflow: hidden;
		border-radius: 50%;
		box-shadow: 0 0 0 1px var(--hairline-strong);
	}

	.swatch-accent {
		background: var(--accent);
	}

	.swatch-container {
		background: var(--container-hover);
	}

	.palette-name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.palette-check {
		display: none;
		place-items: center;
		margin-inline-start: auto;
		color: var(--accent-text);
	}

	.palette-check :global(svg) {
		inline-size: 14px;
		block-size: 14px;
	}

	.mode-control {
		inline-size: 100%;
	}

	/* --- AddAccount Carta Surface Card --- */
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

	.card-list {
		inline-size: 100%;
		min-inline-size: 0;
	}

	.card-emblem {
		display: grid;
		place-items: center;
		inline-size: 56px;
		block-size: 56px;
		border-radius: var(--r-md);
		background: var(--container);
		color: var(--accent-text);
		box-shadow: var(--inner-light);
	}

	.card-emblem :global(svg) {
		inline-size: 28px;
		block-size: 28px;
	}

	.card-dock {
		--bar: var(--bg);
		position: sticky;
		inset-block-end: 0;
		z-index: var(--z-sticky);
		inline-size: 100%;
		margin-block: -8px;
		padding-block: 8px calc(8px + var(--safe-bottom));
		background: var(--bar);
	}

	.card-dock::before {
		content: '';
		position: absolute;
		inset-inline: 0;
		inset-block-end: 100%;
		block-size: 12px;
		background: linear-gradient(to bottom, transparent, var(--bar));
		pointer-events: none;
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

	/* --- Tablet (600px–1023px): spacious editorial vertical layout with full tablet rail preview --- */
	@media (width >= 600px) {
		.stage {
			padding: 8px var(--gutter) 28px;
		}

		.card-shell {
			padding: 36px 32px 28px;
			border-radius: var(--r-xl);
			background: var(--surface);
			box-shadow: var(--elev-3), var(--inner-light);
		}

		.card-dock {
			--bar: var(--surface);
		}

		.editorial-step {
			max-inline-size: 760px;
			gap: 24px;
		}

		.showcase-canvas {
			padding: 20px;
		}

		.rail-body {
			gap: 20px;
		}

		.copy-stack {
			gap: 10px;
		}

		.step-title {
			font: 480 clamp(1.85rem, 1.5rem + 0.9vw, 2.25rem) / 1.12 var(--font-display);
			letter-spacing: -0.02em;
		}

		.step-body {
			max-inline-size: 56ch;
		}

		.theme-controls {
			grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
			align-items: center;
			gap: 12px;
		}

		.palette-chip {
			justify-content: flex-start;
			padding-inline: 12px;
		}

		.palette-check {
			display: grid;
		}
	}

	/* --- Desktop (>= 1024px) & Landscape Tablet: Full-Viewport Asymmetric Editorial Split --- */
	@media (width >= 1024px), ((width >= 760px) and (orientation: landscape) and (height < 760px)) {
		.onboarding.is-split {
			padding-block-start: 0;
		}

		.onboarding.is-split .stage {
			padding: 0;
		}

		.onboarding.is-split .editorial-step {
			grid-template-rows: minmax(0, 1fr);
			grid-template-columns: clamp(348px, 31vw, 448px) minmax(0, 1fr);
			max-inline-size: none;
			gap: 0;
			block-size: 100%;
		}

		.onboarding.is-split .copy-pane {
			order: 1;
			block-size: 100%;
			padding: 24px clamp(20px, 2.8vw, 42px) 32px;
			overflow-y: auto;
		}

		.rail-header {
			flex-shrink: 0;
		}

		.onboarding.is-split .rail-body {
			flex: 1;
			display: grid;
			align-content: center;
			gap: 28px;
			padding-block: 16px 28px;
		}

		.onboarding.is-split .copy-stack {
			gap: 12px;
		}

		/* The list scrolls inside the rail, between its header and the dock; the preview stays. */
		.onboarding.is-split .editorial-step.is-list .preview-pane {
			display: flex;
		}

		.onboarding.is-split .editorial-step.is-list .copy-pane {
			overflow: hidden;
		}

		.onboarding.is-split .editorial-step.is-list .rail-body {
			align-content: stretch;
			gap: 20px;
			padding-block: 16px 0;
		}

		.onboarding.is-split .display-title {
			font: 450 clamp(2.25rem, 1.6rem + 1.5vw, 3.1rem) / 1.06 var(--font-display);
			letter-spacing: -0.025em;
		}

		.onboarding.is-split .step-title {
			font: 460 clamp(1.9rem, 1.45rem + 0.9vw, 2.45rem) / 1.1 var(--font-display);
			letter-spacing: -0.02em;
		}

		.onboarding.is-split .step-body {
			max-inline-size: 38ch;
			line-height: 1.55;
		}

		.onboarding.is-split .theme-controls {
			grid-template-columns: minmax(0, 1fr);
			gap: 12px;
			margin-block-start: 8px;
		}

		.onboarding.is-split .palette-picker {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}

		.onboarding.is-split .palette-chip {
			flex-direction: column;
			align-items: flex-start;
			gap: 10px;
			padding: 12px;
			min-block-size: 72px;
		}

		.onboarding.is-split .palette-check {
			position: absolute;
			inset-block-start: 10px;
			inset-inline-end: 10px;
		}

		.onboarding.is-split .preview-pane {
			order: 2;
			block-size: 100%;
			min-block-size: 0;
			padding: 18px 18px 18px 0;
		}

		.onboarding.is-split .showcase-canvas {
			padding: clamp(16px, 2vw, 28px);
			border-radius: 24px;
			background:
				radial-gradient(
					75% 55% at 50% 0%,
					color-mix(in oklch, var(--container) 62%, transparent),
					transparent 72%
				),
				var(--surface-sunken);
		}
	}

	.nothing-to-link-note {
		display: grid;
		justify-items: start;
		gap: 8px;
		padding: 12px 14px;
		border-radius: var(--r-md);
		background: var(--surface-sunken);
		border: 1px solid var(--border-subtle);
		text-align: start;
	}

	.nothing-to-link-note p {
		margin: 0;
		color: var(--text-muted);
		font: var(--type-meta);
		text-wrap: pretty;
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
