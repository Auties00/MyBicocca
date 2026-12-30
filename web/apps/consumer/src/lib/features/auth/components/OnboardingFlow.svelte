<script lang="ts">
	import '#lib/features/calendar/swatch.css';
	import { onDestroy, onMount, tick, untrack } from 'svelte';
	import IconArrowRight from '~icons/ph/arrow-right';
	import IconBookOpen from '~icons/ph/book-open-text';
	import IconCaretDown from '~icons/ph/caret-down';
	import IconCheck from '~icons/ph/check-bold';
	import IconClipboardText from '~icons/ph/clipboard-text';
	import IconCircleHalf from '~icons/ph/circle-half';
	import IconCoffee from '~icons/ph/coffee';
	import IconForkKnife from '~icons/ph/fork-knife';
	import IconGraduationCap from '~icons/ph/graduation-cap';
	import IconLockKey from '~icons/ph/lock-key';
	import IconMoon from '~icons/ph/moon';
	import IconScan from '~icons/ph/scan';
	import IconSignIn from '~icons/ph/sign-in';
	import IconStudent from '~icons/ph/student';
	import IconSun from '~icons/ph/sun';
	import IconUsersThree from '~icons/ph/users-three';
	import IconX from '~icons/ph/x';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { prewarmRemoteMoodleBrowser } from '#lib/api/auth/moodleAuth.ts';
	import { academicYearLabel } from '#lib/data/academicYear.ts';
	import { careerShortLabels, isOpenCareer } from '#lib/data/careers.ts';
	import ImportPane from '#lib/features/calendar/components/ImportPane.svelte';
	import { colorKeySwatch } from '#lib/features/calendars/colors.ts';
	import { linkFragment } from '#lib/features/calendars/link.ts';
	import PhoneField from '#lib/features/coffeecapp/components/PhoneField.svelte';
	import CourseSelection from '#lib/features/courseSelection/components/CourseSelection.svelte';
	import ElearningCourses from '#lib/features/courseSelection/components/ElearningCourses.svelte';
	import { yearGroupTitle } from '#lib/features/courseSelection/labels.ts';
	import Flag from '#lib/features/settings/components/language/Flag.svelte';
	import { modeLabels, paletteNames } from '#lib/features/settings/labels.ts';
	import { language, type LanguageChoice } from '#lib/features/settings/language.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { canScanQr } from '#lib/qr/camera.ts';
	import QrScanner from '#lib/qr/QrScanner.svelte';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import { waitForTaken } from '../moodleHandoffStore.ts';
	import { haptics } from '#lib/ui/haptics.svelte.ts';
	import IconButton from '#lib/ui/IconButton.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import { reducedMotion, UprightQuery } from '#lib/ui/media.ts';
	import PasswordField from '#lib/ui/PasswordField.svelte';
	import SegmentedControl from '#lib/ui/SegmentedControl.svelte';
	import Tabs from '#lib/ui/Tabs.svelte';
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
	import { onReturnToTab } from '../moodleSignInChannel.ts';
	import {
		MOODLE_ERROR_QUERY,
		MOODLE_RESUME_QUERY,
		elearningErrorCode
	} from '../moodleSignInProtocol.ts';
	import { onForwardToSignIn, takeReturn } from '../signInDocument.ts';
	import { startAtTop, stepScreen } from '../startAtTop.svelte.ts';
	import { stepHref } from '../stepHref.ts';
	import { waitAtMost } from '../waitAtMost.svelte.ts';
	import { markedState, syncStepUrl } from '../stepUrl.svelte.ts';
	import CareerList from './CareerList.svelte';
	import OnboardingChrome from './OnboardingChrome.svelte';
	import OnboardingModals from './OnboardingModals.svelte';
	import OnboardingPreviewScenes, { type PreviewSceneKind } from './OnboardingPreviewScenes.svelte';
	import { pinIfRoom } from '#lib/ui/pinIfRoom.ts';

	interface Props {
		mode: OnboardingMode;
		onclose?: () => void;
	}

	let { mode, onclose }: Props = $props();

	const flow = new OnboardingController(untrack(() => mode));

	/*
	 * Each year of the courses and of the e-learning courses is a page of its step with its own
	 * address, so the browser's back and forward move between them.
	 */
	const returned = takeReturn();
	const stepNav = syncStepUrl(
		flow,
		{
			shown: () => {
				const year =
					flow.step === 'courses'
						? flow.shownCourseYear()
						: flow.step === 'elearning_courses'
							? flow.shownElearningYear()
							: undefined;
				return year === undefined ? undefined : String(year);
			},
			choose: (year) => {
				if (flow.step === 'courses') flow.showCourseYear(Number(year));
				else if (flow.step === 'elearning_courses') flow.showElearningYear(Number(year));
			}
		},
		returned !== undefined
	);

	/*
	 * Back from an E-Learning sign-in in this tab, or one that found no tab to hand its tokens to: the
	 * onboarding goes on from where it was, with its history. The state it comes back for is on its
	 * entry, or in the address, which drops what the sign-in brought (see `stepHref`).
	 *
	 * The sign-in has a document of its own (see `signInDocument.ts`), its entry one of this page's:
	 * the browser going forward to it is heard here, and the progress sealed again before it loads.
	 */
	/* The progress is taken and not yet put back: leaving now would lose it. */
	let restoring = false;
	const address = window.location.href;
	const arrival = new URL(address).searchParams;
	const resumeState = arrival.get(MOODLE_RESUME_QUERY) ?? returned ?? markedState();
	if (resumeState) {
		stepNav.hold();
		restoring = true;
		void flow.resumeMoodle(resumeState, arrival.get(MOODLE_ERROR_QUERY)).then((outcome) => {
			restoring = false;
			/* The address and its entry stay, for the page loaded again. */
			if (outcome === 'unanswered') return;
			if (outcome === 'elsewhere') {
				finishedElsewhere = true;
				void waitForOtherTab(resumeState);
			}
			stepNav.release(
				outcome === 'none' || outcome === 'elsewhere' ? undefined : 'elearning',
				flow.moodle.nextState()
			);
		});
	}
	$effect(() => {
		if (flow.unansweredLeft()) stepNav.release();
	});
	onMount(() =>
		onForwardToSignIn(() =>
			restoring ? undefined : flow.moodle.leaveAgain(stepHref(address, 'elearning', undefined))
		)
	);
	flow.moodle.leaveForSignIn = (to) => stepNav.leave(to);

	/*
	 * A friend's calendar comes from the QR code their app shows, as on Android; without a camera,
	 * from the link they sent, pasted from the clipboard.
	 */
	let canScan = $state(false);
	let scanning = $state(false);
	let friendsError = $state<'invalid_qr' | 'invalid_link' | 'clipboard' | null>(null);

	onMount(() => {
		void canScanQr().then((available) => (canScan = available));
	});

	function openFriendCalendar(raw: string, from: 'qr' | 'link') {
		const fragment = linkFragment(raw.trim());
		if (fragment === null) {
			friendsError = from === 'qr' ? 'invalid_qr' : 'invalid_link';
			return;
		}
		friendsError = null;
		void flow.openSharedCalendar(fragment);
	}

	function scanFriendCalendar() {
		friendsError = null;
		scanning = true;
	}

	async function pasteFriendCalendar() {
		friendsError = null;
		try {
			openFriendCalendar(await navigator.clipboard.readText(), 'link');
		} catch {
			friendsError = 'clipboard';
		}
	}

	const friendsErrorMessage = $derived(
		friendsError === 'invalid_qr'
			? m.onboarding_friends_invalid_qr()
			: friendsError === 'invalid_link'
				? m.calendars_import_link_invalid()
				: friendsError === 'clipboard'
					? m.onboarding_friends_clipboard_failed()
					: undefined
	);

	/* Continue moves through a step's years, and on to the next step after the last. */
	function continueYears(
		years: readonly number[],
		shown: number | undefined,
		show: (year: number) => void
	) {
		const index = shown === undefined ? -1 : years.indexOf(shown);
		if (index !== -1 && index < years.length - 1) show(years[index + 1]);
		else flow.next();
	}
	onDestroy(() => flow.dispose());

	let online = $state(typeof navigator === 'undefined' ? true : navigator.onLine);

	/* The mensa copy is only as wide as its one-line buttons need, so the art beside it takes the rest. */
	let stepShell = $state<HTMLElement>();
	let copyColumn = $state<number>();
	function measureCopyColumn() {
		const copy = stepShell?.querySelector<HTMLElement>('.copy-pane');
		const row = copy?.querySelector<HTMLElement>('.actions-bar');
		if (!copy || !row || !stepShell?.classList.contains('is-wide-copy')) {
			copyColumn = undefined;
			return;
		}
		const rowLeft = row.getBoundingClientRect().left - copy.getBoundingClientRect().left;
		copyColumn = Math.ceil(rowLeft + naturalRowWidth(row) + 16);
	}
	// The width the buttons need on one line, whatever the column currently wraps them to.
	function naturalRowWidth(row: HTMLElement): number {
		const items = [...row.children] as HTMLElement[];
		const saved = items.map((el) => [el.style.width, el.style.flexShrink]);
		const wrap = row.style.flexWrap;
		row.style.flexWrap = 'nowrap';
		for (const el of items) {
			el.style.width = 'max-content';
			el.style.flexShrink = '0';
		}
		const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
		const width =
			items.reduce((sum, el) => sum + el.getBoundingClientRect().width, 0) +
			gap * Math.max(0, items.length - 1);
		items.forEach((el, i) => {
			[el.style.width, el.style.flexShrink] = saved[i];
		});
		row.style.flexWrap = wrap;
		return width;
	}
	$effect(() => {
		void flow.step;
		void tick().then(measureCopyColumn);
	});
	$effect(() => {
		if (!stepShell) return;
		const observer = new ResizeObserver(measureCopyColumn);
		observer.observe(stepShell);
		return () => observer.disconnect();
	});
	let handoffActive = $state(false);
	/* The sign-in this page came back from ended in another tab, with the setup: that tab has the app. */
	let finishedElsewhere = $state(false);
	/*
	 * The app opens here once that tab's setup is stored, or given up: opened before, it would start
	 * without the account (slow storage, a tab still writing). Not waited for longer than
	 * TAKEN_WAIT_MS, so that a tab closed before it settled never holds this one in the dialog.
	 */
	let elsewhereStored = $state(false);
	async function waitForOtherTab(state: string) {
		await waitForTaken(state);
		elsewhereStored = true;
	}
	let expandedOptional = $state<'affluences' | 'mensa' | 'coffeecapp' | null>('mensa');

	/*
	 * Tokens a sign-in sealed while this tab slept are taken on coming back to it. Back from the
	 * sign-in this page went to, restored as it left, it loads again and goes on from the address.
	 */
	onMount(() => {
		const stopWatching = onReturnToTab((restored) => {
			if (restored && flow.moodle.leaving) location.reload();
			else void flow.claimMoodleTokens();
		});
		/* Closed, or another page in its place: the progress sealed for the sign-in goes too. */
		const leave = () => flow.moodle.leavingPage();
		window.addEventListener('pagehide', leave);
		return () => {
			stopWatching();
			window.removeEventListener('pagehide', leave);
		};
	});

	// Surface an error redirected back from `/login/moodle-remote` when a browser could not close the tab.
	onMount(() => {
		const url = new URL(window.location.href);
		const redirectedError = url.searchParams.get(MOODLE_ERROR_QUERY);
		if (redirectedError && !resumeState) {
			url.searchParams.delete(MOODLE_ERROR_QUERY);
			history.replaceState(history.state, '', url.pathname + url.search + url.hash);
			flow.elearningError = elearningErrorCode(redirectedError);
			flow.moodleModalOpen = true;
		}
	});

	// Start warming the remote Chromium container as soon as onboarding begins and keep it warm
	// across steps until E-learning sign-in completes (throttled client-side to once per 25s).
	$effect(() => {
		const needsElearning =
			flow.elearningStatus !== 'connected' &&
			(flow.step === 'welcome' ||
				flow.step === 'language' ||
				flow.step === 'theme' ||
				flow.step === 'esse3' ||
				flow.step === 'career' ||
				flow.step === 'courses' ||
				flow.step === 'elearning');
		if (online && needsElearning && !__DEMO__) {
			prewarmRemoteMoodleBrowser();
		}
	});

	/* As `min-` and `max-`: Chrome before 104 matches no range, and the build rewrites only CSS's. No
	   parentheses around the second query: Chrome 91 reads `((a) and (b))` as `not all`. */
	const splitMedia = new UprightQuery(
		'(min-width: 1024px), (min-width: 760px) and (orientation: landscape) and (max-height: 759.98px)',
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

	/* The page scrolls, or on some layouts the words' column or its list. */
	startAtTop(
		() => stepScreen(flow),
		() => stepShell?.querySelectorAll('.copy-pane, .copy-stack') ?? []
	);

	const SCENES: Partial<Record<OnboardingStep, PreviewSceneKind>> = {
		optional_services: 'mensa',
		career: 'esse3',
		courses: 'welcome',
		elearning_courses: 'elearning',
		friends: 'friends'
	};
	const activeScene = $derived<PreviewSceneKind>(
		SCENES[flow.step] ?? (flow.step as PreviewSceneKind)
	);

	/*
	 * Continue waits for the year on screen only while it loads: a failure never blocks the setup,
	 * and the other years and careers go on loading behind.
	 */
	const shownCourseYear = $derived(flow.shownCourseYear());
	const coursesPending = $derived(
		flow.courses.plan === undefined
			? flow.courses.error === undefined
			: shownCourseYear !== undefined && flow.courses.yearLoading(shownCourseYear)
	);
	const coursePage = $derived(
		flow.courses.planGroups.find((group) => group.courseYear === shownCourseYear)
	);

	const shownElearningYear = $derived(flow.shownElearningYear());
	const elearningPage = $derived(
		flow.spaces.plannedYears.find((year) => year.courseYear === shownElearningYear)
	);
	/*
	 * Continue waits here too, or the list coming in would put a button that enrols in a course under
	 * the finger. Moodle can be slow and is not needed to go on: 5 seconds at most. A press under way
	 * as the list comes in, on time or late, reaches none of its buttons.
	 */
	const elearningWait = waitAtMost(
		() => flow.step === 'elearning_courses' && flow.spaces.yearLoading(shownElearningYear)
	);

	/* Each career's tab: its short name, then whether it is open. */
	const careerLabels = $derived(careerShortLabels(flow.careers));
	const careerTabs = $derived(
		flow.pickedCareers.map((career) => ({
			value: String(career.id),
			label: careerLabels.get(career.id) ?? career.description,
			detail: isOpenCareer(career) ? m.common_career_open() : m.common_career_closed()
		}))
	);

	const MODE_ICONS = { system: IconCircleHalf, light: IconSun, dark: IconMoon } as const;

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

	function pickMode(nextMode: ThemeMode, el: HTMLElement) {
		haptics.tap();
		theme.set({ mode: nextMode }, el);
	}

	/* Each language named in itself, as the Settings page lists them. */
	const languageOptions: readonly { value: LanguageChoice; label: string; lang?: string }[] = [
		{ value: 'system', label: m.settings_language_system() },
		{ value: 'it', label: 'Italiano', lang: 'it' },
		{ value: 'en', label: 'English', lang: 'en' }
	];

	/* The language being applied: the page reloads in it, on this step, once its flag has waved. */
	let languagePending = $state<LanguageChoice>();
	let languageTimer: ReturnType<typeof setTimeout> | undefined;
	const languageChoice = $derived(languagePending ?? language.choice);
	onDestroy(() => clearTimeout(languageTimer));

	function pickLanguage(choice: LanguageChoice) {
		if (choice === languageChoice) return;
		haptics.tap();
		languagePending = choice;
		clearTimeout(languageTimer);
		languageTimer = setTimeout(
			() => {
				language.set(choice);
				languagePending = undefined;
			},
			reducedMotion.current ? 0 : 600
		);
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
			await goto(resolve('calendar'), { replace: true });
		} else {
			const result = await flow.commit();
			if (!result.ok) return;
			await goto(resolve('calendar'), { replace: true });
		}
	}
</script>

<svelte:window bind:online onpopstate={stepNav.traversed} />

{#snippet topBar(embedded: boolean)}
	<OnboardingChrome
		variant="topbar"
		topbar={{
			visible: showTopBar,
			canGoBack: flow.canGoBack,
			showWordmark: flow.step === 'welcome',
			segmentFills,
			disabled: flow.hasInFlightWork || handoffActive,
			embedded,
			narrow: !isTourMode,
			onback: () => stepNav.back(),
			onclose
		}}
	/>
{/snippet}

{#snippet careerStep()}
	<h1 class="step-title" tabindex="-1">{m.courses_career_title()}</h1>
	<p class="step-body">{m.courses_career_body()}</p>
	<div class="step-list">
		<CareerList
			careers={flow.careers}
			picked={(careerId) => flow.isPicked(careerId)}
			label={m.courses_career_title()}
			onpick={(careerId, picked) => flow.pickCareer(careerId, picked)}
		/>
		{#if flow.pickedCareers.length === 0}
			<p class="step-hint" role="status">{m.courses_career_none()}</p>
		{/if}
	</div>
{/snippet}

{#snippet careerCourses(value: string)}
	<CourseSelection
		controller={flow.coursesOf(Number(value))}
		year={flow.shownCourseYear(Number(value))}
		onretry={() => void flow.loadCourses(true)}
		paged
	/>
{/snippet}

{#snippet coursesStep()}
	{@const loadingPlan = flow.courses.plan === undefined && flow.courses.error === undefined}
	<h1 class="step-title" tabindex="-1">
		{#if coursePage && coursePage.courseYear > 0}
			{m.onboarding_courses_year_title({ year: yearGroupTitle(coursePage) })}
		{:else if loadingPlan}
			{m.onboarding_courses_loading_title()}
		{:else}
			{m.courses_step_title()}
		{/if}
	</h1>
	<p class="step-body">
		{#if coursePage && coursePage.academicYear > 0}
			{m.onboarding_courses_year_body({ year: academicYearLabel(coursePage.academicYear) })}
		{:else if loadingPlan}
			{m.onboarding_courses_loading_body()}
		{:else}
			{m.courses_step_body()}
		{/if}
	</p>
	<div class="step-list">
		{#if careerTabs.length > 1 && flow.coursesCareerId !== null}
			<!-- One list per career: the tab on screen loads first, the others follow. -->
			<div class="career-tabs">
				<Tabs
					items={careerTabs}
					value={String(flow.coursesCareerId)}
					label={m.common_careers_label()}
					onchange={(value) => flow.showCourses(Number(value))}
					panel={careerCourses}
				/>
			</div>
		{:else}
			<CourseSelection
				controller={flow.courses}
				year={shownCourseYear}
				onretry={() => void flow.loadCourses(true)}
				paged
			/>
		{/if}
	</div>
{/snippet}

{#snippet friendsStep()}
	<h1 class="step-title" tabindex="-1">{m.onboarding_friends_title()}</h1>
	<p class="step-body">
		{canScan ? m.onboarding_friends_body() : m.onboarding_friends_body_paste()}
	</p>
	{#if friendsErrorMessage}
		<Banner tone="danger" role="alert" message={friendsErrorMessage} />
	{/if}
	{#if flow.sharedCalendars.length > 0}
		<div class="friends">
			<ListGroup title={m.onboarding_friends_added()} size="sm" level={2}>
				{#each flow.sharedCalendars as staged (staged.fragment)}
					{@const swatch = staged.colorKey ? colorKeySwatch(staged.colorKey) : null}
					{#snippet chip()}
						<span
							class="calendar-swatch friend-swatch"
							aria-hidden="true"
							style:--sw-h={swatch?.hue}
							style:--sw-c={swatch?.chroma}
						></span>
					{/snippet}
					{#snippet remove()}
						<IconButton
							icon={IconX}
							label={m.onboarding_friends_remove({ name: staged.calendar.name })}
							size="sm"
							onclick={() => flow.dropSharedCalendar(staged.fragment)}
						/>
					{/snippet}
					<ListRow
						title={staged.calendar.name}
						description={[
							staged.calendar.programCode,
							academicYearLabel(staged.calendar.academicYear),
							m.onboarding_friends_courses({ count: staged.calendar.courses.length })
						].join(' · ')}
						leading={chip}
						trailing={remove}
						lines={1}
					/>
				{/each}
			</ListGroup>
		</div>
	{/if}
{/snippet}

<!-- Android's: scanning first, or going on once a calendar is in; the paste stands in without a camera. -->
{#snippet friendsDock()}
	{@const add = canScan
		? { label: m.onboarding_friends_scan(), icon: IconScan, run: scanFriendCalendar }
		: { label: m.onboarding_friends_paste(), icon: IconClipboardText, run: pasteFriendCalendar }}
	{#if flow.sharedCalendars.length > 0}
		<OnboardingChrome
			variant="dock"
			dock={{
				primaryLabel: m.onboarding_continue(),
				primaryTrailingIcon: IconArrowRight,
				onprimary: () => flow.next(),
				secondaryLabel: add.label,
				onsecondary: () => void add.run()
			}}
		/>
	{:else}
		<OnboardingChrome
			variant="dock"
			dock={{
				primaryLabel: add.label,
				primaryIcon: add.icon,
				onprimary: () => void add.run(),
				secondaryLabel: m.onboarding_maybe_later(),
				onsecondary: () => flow.next()
			}}
		/>
	{/if}
{/snippet}

{#snippet elearningCoursesStep()}
	<h1 class="step-title" tabindex="-1">
		{#if elearningPage && (elearningPage.courseYear > 0 || flow.spaces.plannedYears.length > 1)}
			{m.onboarding_elearning_courses_year_title({ year: yearGroupTitle(elearningPage) })}
		{:else}
			{m.courses_elearning_title()}
		{/if}
	</h1>
	<p class="step-body">
		{elearningPage && elearningPage.academicYear > 0
			? `${academicYearLabel(elearningPage.academicYear)} · ${m.courses_elearning_body()}`
			: m.courses_elearning_body()}
	</p>
	<div class={['step-list', { 'is-fresh': elearningWait.fresh }]}>
		<ElearningCourses
			controller={flow.spaces}
			year={shownElearningYear}
			onretry={() => void flow.loadSpaces(true)}
		/>
	</div>
{/snippet}

{#snippet listDock()}
	{#if flow.step === 'career'}
		<OnboardingChrome
			variant="dock"
			dock={{
				primaryLabel: m.onboarding_continue(),
				primaryTrailingIcon: IconArrowRight,
				primaryDisabled: flow.pickedCareers.length === 0,
				onprimary: () => flow.confirmCareers()
			}}
		/>
	{:else if flow.step === 'courses'}
		<OnboardingChrome
			variant="dock"
			dock={{
				primaryLabel: m.onboarding_continue(),
				primaryTrailingIcon: IconArrowRight,
				primaryLoading: coursesPending,
				onprimary: () =>
					continueYears(flow.courseYearsOf(), shownCourseYear, (year) => flow.showCourseYear(year))
			}}
		/>
	{:else}
		<OnboardingChrome
			variant="dock"
			dock={{
				primaryLabel: m.onboarding_continue(),
				primaryTrailingIcon: IconArrowRight,
				primaryLoading: elearningWait.waiting,
				primaryDisabled: flow.spaces.busy,
				onprimary: () =>
					continueYears(flow.elearningYears, shownElearningYear, (year) =>
						flow.showElearningYear(year)
					)
			}}
		/>
	{/if}
{/snippet}

<main
	id="main"
	class={['onboarding', { 'is-add': !isTourMode, 'is-split': isDesktopSplit }]}
	data-page-fill={isTourMode ? 'viewport' : undefined}
>
	<div class="doodles" aria-hidden="true" style:--doodle-step={flow.stepIndex}></div>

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

					<section class={['service-item', { connected: flow.coffeecAppStatus === 'connected' }]}>
						<button
							type="button"
							class="service-trigger"
							aria-expanded={expandedOptional === 'coffeecapp'}
							onclick={() =>
								(expandedOptional = expandedOptional === 'coffeecapp' ? null : 'coffeecapp')}
						>
							<span class={['svc-badge', { done: flow.coffeecAppStatus === 'connected' }]}>
								{#if flow.coffeecAppStatus === 'connected'}
									<IconCheck aria-hidden="true" />
								{:else}
									<IconCoffee aria-hidden="true" />
								{/if}
							</span>
							<span class="svc-meta">
								<strong>{m.coffeecapp_title()}</strong>
								<small>
									{flow.coffeecAppStatus === 'connected'
										? m.onboarding_coffeecapp_connected()
										: m.onboarding_coffeecapp_open_cta()}
								</small>
							</span>
							<span class={['caret', { open: expandedOptional === 'coffeecapp' }]}>
								<IconCaretDown aria-hidden="true" />
							</span>
						</button>
						{#if expandedOptional === 'coffeecapp' && flow.coffeecAppStatus !== 'connected'}
							<form
								class="service-panel"
								onsubmit={(e) => {
									e.preventDefault();
									void flow.submitCoffeecApp();
								}}
							>
								{#if flow.coffeecAppError}
									<Banner tone="danger" message={flow.coffeecAppError} />
								{/if}
								<PhoneField
									label={m.coffeecapp_phone()}
									description={m.coffeecapp_phone_hint()}
									placeholder={m.coffeecapp_phone_placeholder()}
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
									error={flow.coffeecAppBadCredentials ? m.coffeecapp_sign_in_failed() : undefined}
									bind:value={flow.coffeecAppPassword}
									oninput={() => (flow.coffeecAppBadCredentials = false)}
								/>
								<Button
									type="submit"
									variant="solid"
									full
									loading={flow.coffeecAppStatus === 'loading'}
									disabled={!flow.coffeecAppPhone.trim() || !flow.coffeecAppPassword}
								>
									{m.coffeecapp_sign_in()}
								</Button>
								<p class="coffeecapp-app-note">{m.coffeecapp_account_in_app()}</p>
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
			<!-- AddAccount Steps 1–2: Centered Carta Surface Card -->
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
				{:else if flow.step === 'friends'}
					<div class="card-emblem" aria-hidden="true"><IconUsersThree /></div>
					<header class="card-head-block">{@render friendsStep()}</header>
					{@render friendsDock()}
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
					<div class="card-dock" {@attach pinIfRoom()}>{@render listDock()}</div>
				{/if}
			</section>
		{:else}
			<!-- First-Launch Adaptive Layout: Mobile Flow / Tablet Editorial / Full-Viewport Desktop Split -->
			<div
				bind:this={stepShell}
				style:--copy-col={copyColumn === undefined ? undefined : `${copyColumn}px`}
				class={[
					'editorial-step',
					{
						'is-theme': flow.step === 'theme',
						'is-list': isListStep,
						'is-wide-copy': flow.step === 'mensa' || flow.step === 'coffeecapp'
					}
				]}
			>
				<div class="preview-pane">
					<div class="showcase-canvas">
						<OnboardingPreviewScenes
							scene={activeScene}
							timeoutLabel={activeTimeoutLabel}
							orbit={!isListStep}
						/>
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
							{:else if flow.step === 'friends'}
								{@render friendsStep()}
							{:else if flow.step === 'welcome'}
								<h1 class="display-title" tabindex="-1">{m.onboarding_welcome_headline()}</h1>
								<p class="step-body">{m.onboarding_welcome_body()}</p>
							{:else if flow.step === 'language'}
								<h1 class="step-title" tabindex="-1">{m.onboarding_language_title()}</h1>
								<p class="step-body">{m.onboarding_language_body()}</p>
								<div
									class="palette-picker language-picker"
									role="radiogroup"
									aria-label={m.settings_language_legend()}
								>
									{#each languageOptions as option (option.value)}
										{@const selected = languageChoice === option.value}
										<button
											type="button"
											role="radio"
											aria-checked={selected}
											class={['palette-chip', 'language-chip', { selected }]}
											lang={option.lang}
											onclick={() => pickLanguage(option.value)}
										>
											<Flag kind={option.value} waving={languagePending === option.value} />
											<span class="palette-name">{option.label}</span>
											{#if selected}
												<span class="palette-check" aria-hidden="true">
													<IconCheck />
												</span>
											{/if}
										</button>
									{/each}
								</div>
							{:else if flow.step === 'theme' && flow.themeStage === 'brightness'}
								<h1 class="step-title" tabindex="-1">{m.onboarding_brightness_title()}</h1>
								<p class="step-body">{m.onboarding_brightness_body()}</p>
								<div class="theme-controls">
									<div class="palette-picker" role="radiogroup" aria-label={m.shell_theme_label()}>
										{#each themeModes as value (value)}
											{@const selected = theme.mode === value}
											{@const ModeIcon = MODE_ICONS[value]}
											<button
												type="button"
												role="radio"
												aria-checked={selected}
												class={['palette-chip', { selected }]}
												onclick={(e) => pickMode(value, e.currentTarget)}
											>
												<span class="mode-glyph" aria-hidden="true"><ModeIcon /></span>
												<span class="palette-name">{modeLabels[value]()}</span>
												{#if selected}
													<span class="palette-check" aria-hidden="true">
														<IconCheck />
													</span>
												{/if}
											</button>
										{/each}
									</div>
								</div>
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
							{:else if flow.step === 'coffeecapp'}
								<h1 class="step-title" tabindex="-1">{m.onboarding_coffeecapp_title()}</h1>
								<p class="step-body">{m.onboarding_coffeecapp_body()}</p>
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
							{:else if flow.step === 'friends'}
								{@render friendsDock()}
							{:else if flow.step === 'welcome'}
								<OnboardingChrome
									variant="dock"
									dock={{
										primaryLabel: m.onboarding_welcome_cta(),
										primaryTrailingIcon: IconArrowRight,
										onprimary: () => flow.next()
									}}
								/>
							{:else if flow.step === 'language'}
								<OnboardingChrome
									variant="dock"
									dock={{
										primaryLabel: m.onboarding_continue(),
										primaryTrailingIcon: IconArrowRight,
										primaryDisabled: languagePending !== undefined,
										onprimary: () => flow.next()
									}}
								/>
							{:else if flow.step === 'theme'}
								<OnboardingChrome
									variant="dock"
									dock={{
										primaryLabel: m.onboarding_continue(),
										primaryTrailingIcon: IconArrowRight,
										onprimary: () => flow.continueTheme()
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
											nothingToLink ? flow.skipAffluences() : flow.signInWithAffluences(),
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
							{:else if flow.step === 'coffeecapp'}
								{#if flow.coffeecAppStatus === 'connected'}
									<!-- Back on the step after signing in: the sign-in is kept, so only going on is offered. -->
									<OnboardingChrome
										variant="dock"
										dock={{
											primaryLabel: m.onboarding_continue(),
											primaryTrailingIcon: IconArrowRight,
											onprimary: () => flow.next()
										}}
									/>
								{:else}
									<OnboardingChrome
										variant="dock"
										dock={{
											primaryLabel: m.onboarding_coffeecapp_open_cta(),
											primaryIcon: IconCoffee,
											onprimary: () => {
												flow.coffeecAppError = null;
												flow.coffeecAppBadCredentials = false;
												flow.coffeecAppModalOpen = true;
											},
											secondaryLabel: m.onboarding_maybe_later(),
											onsecondary: () => flow.skipCoffeecApp()
										}}
									/>
								{/if}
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

{#if scanning}
	<QrScanner
		title={m.calendars_import_scanner_title()}
		hint={m.calendars_import_scanner_hint()}
		manualLabel={m.onboarding_friends_paste()}
		onscan={(raw) => {
			scanning = false;
			openFriendCalendar(raw, 'qr');
		}}
		onclose={() => (scanning = false)}
		onmanual={() => {
			scanning = false;
			void pasteFriendCalendar();
		}}
	/>
{/if}

<!-- The calendar is added with the account: until then there is nothing to show it in. -->
<ImportPane
	importing={flow.friendImport}
	shown={[]}
	onadd={() => flow.keepSharedCalendar()}
	onclose={() => flow.closeSharedCalendar()}
/>

<Dialog
	open={finishedElsewhere}
	title={m.onboarding_finished_elsewhere()}
	role="alertdialog"
	dismissible={false}
	size="sm"
>
	{#snippet footer()}
		<Button
			variant="solid"
			href={resolve('/(app)')}
			data-sveltekit-reload
			loading={!elsewhereStored}
			disabled={!elsewhereStored}
		>
			{m.auth_back_to_app()}
		</Button>
	{/snippet}
</Dialog>

{#if handoffActive}
	<div class="handoff-overlay" aria-hidden="true">
		<div class="handoff-mark">
			<Wordmark size={36} />
		</div>
	</div>
{/if}

<style>
	.onboarding {
		position: relative;
		isolation: isolate;
		display: flex;
		flex-direction: column;
		block-size: var(--vv-page-height, 100dvh);
		min-block-size: var(--vv-page-height, 100dvh);
		background: var(--doodle-surface);
		color: var(--text);
		padding: var(--safe-top) var(--safe-right) 0 var(--safe-left);
		overflow: hidden;
	}

	/*
	 * The Android onboarding backdrop: its surface, and its doodle tile tinted with the palette's primary
	 * blended into its on-surface colour (75% primary light, 65% dark) at 25% or 35% alpha.
	 */
	.onboarding {
		--doodle-surface: light-dark(#fffbfb, #0b0808);
		--doodle-tint: light-dark(
			color-mix(in srgb, color-mix(in srgb, #211a1b 25%, #d81648) 25%, transparent),
			color-mix(in srgb, color-mix(in srgb, #f3e7e9 35%, #d81648) 35%, transparent)
		);
	}

	:global([data-palette='oceano']) .onboarding {
		--doodle-surface: light-dark(#f9f9ff, #111318);
		--doodle-tint: light-dark(
			color-mix(in srgb, color-mix(in srgb, #191c20 25%, #415f91) 25%, transparent),
			color-mix(in srgb, color-mix(in srgb, #e2e2e9 35%, #aac7ff) 35%, transparent)
		);
	}

	:global([data-palette='bosco']) .onboarding {
		--doodle-surface: light-dark(#f7fbf1, #111511);
		--doodle-tint: light-dark(
			color-mix(in srgb, color-mix(in srgb, #191d16 25%, #386a20) 25%, transparent),
			color-mix(in srgb, color-mix(in srgb, #e0e4da 35%, #9cd67d) 35%, transparent)
		);
	}

	/* Faded out over the bottom quarter, so the copy and the actions stay clear. It glides a little per step. */
	.doodles {
		position: absolute;
		inset: 0;
		z-index: -1;
		pointer-events: none;
		background-color: var(--doodle-tint);
		mask-image:
			url('/assets/onboarding/doodles-tile.png'),
			linear-gradient(to bottom, #000 75%, transparent 100%);
		mask-size:
			256px 256px,
			100% 100%;
		mask-repeat: repeat, no-repeat;
		mask-position:
			calc(var(--doodle-step, 0) * -48px) 0,
			0 0;
		mask-composite: intersect;
		-webkit-mask-image:
			url('/assets/onboarding/doodles-tile.png'),
			linear-gradient(to bottom, #000 75%, transparent 100%);
		-webkit-mask-size:
			256px 256px,
			100% 100%;
		-webkit-mask-repeat: repeat, no-repeat;
		-webkit-mask-position:
			calc(var(--doodle-step, 0) * -48px) 0,
			0 0;
		-webkit-mask-composite: source-in;
		transition: mask-position 380ms cubic-bezier(0.4, 0, 0.2, 1);
	}

	@media (prefers-reduced-motion: reduce) {
		.doodles {
			transition: none;
		}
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

	/* --- List steps (careers, courses, e-learning courses): the list scrolls --- */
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

	.step-list.is-fresh {
		pointer-events: none;
	}

	.step-hint {
		margin: 0;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	/* The courses of one career under its tab, with the room the list has under the page's title. */
	.career-tabs {
		display: grid;
		gap: var(--sp-4);
		min-inline-size: 0;
	}

	.career-tabs :global([role='tabpanel']) {
		display: grid;
		gap: 10px;
		min-inline-size: 0;
		padding-block-start: var(--sp-4);
		outline-offset: 4px;
	}

	.friends {
		inline-size: 100%;
		max-inline-size: 460px;
		margin-block-start: 8px;
	}

	.friend-swatch {
		inline-size: 22px;
		block-size: 22px;
		border-radius: 7px;
		background: var(--sw-accent, var(--accent));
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

	/* --- Theme Step Controls: Palette Swatch Cards, then Light/Dark Cards --- */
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

	.mode-glyph {
		display: grid;
		place-items: center;
		flex-shrink: 0;
		color: var(--accent-text);
	}

	.mode-glyph :global(svg) {
		inline-size: 18px;
		block-size: 18px;
	}

	.language-picker {
		margin-block-start: 4px;
	}

	.language-chip :global(.flag) {
		inline-size: 30px;
	}

	.onboarding.is-split .language-chip :global(.flag) {
		inline-size: 42px;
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

	/* Too little of the list would be left in sight (pinIfRoom): it stands after it. */
	.card-dock:global([data-unpinned]) {
		position: relative;
		inset: auto;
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

		/* The lists of a step sit on the card: their rows are tinted apart from it. */
		.card-shell .step-list {
			--row-fill: color-mix(in oklch, var(--bg) 75%, var(--surface));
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

		/* The mensa copy keeps its buttons on one line; the art starts after them and shrinks only as far as that needs. */
		.onboarding.is-split .editorial-step.is-wide-copy {
			grid-template-columns: var(--copy-col, clamp(460px, 42vw, 600px)) minmax(0, 1fr);
		}

		.onboarding.is-split .editorial-step.is-wide-copy .copy-pane {
			padding-inline-end: 0;
		}

		/* The course list gets a wider rail, so its rows and their splits fit on one line. */
		.onboarding.is-split .editorial-step.is-list {
			grid-template-columns: clamp(460px, 42vw, 620px) minmax(0, 1fr);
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

	.coffeecapp-app-note {
		margin: 0;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	/* The step scrolls with the page instead of being cut at the screen's end, and the names stay whole. */
	:global(html[data-large-text]) .onboarding:not(.is-split) {
		block-size: auto;
		overflow: visible;
	}

	:global(html[data-large-text]) .palette-chip {
		flex-direction: column;
		padding-inline: 4px;
	}

	:global(html[data-large-text]) .palette-name {
		font-size: min(0.875rem, 4.4vw);
	}

	/*
	 * The words and the actions come before the picture of the app: it takes the height they leave,
	 * and shows only where that is enough for it.
	 */
	:global(html[data-large-text]) .onboarding:not(.is-split) .preview-pane {
		container: preview / size;
		min-block-size: 0;
	}

	@container preview (height < 170px) {
		:global(html[data-large-text]) .onboarding:not(.is-split) .showcase-canvas {
			display: none;
		}
	}

	@supports not (container-type: size) {
		@media (height < 900px) {
			:global(html[data-large-text]) .onboarding:not(.is-split) .preview-pane {
				display: none;
			}
		}
	}

	/* The step's actions stay on the screen while its words scroll under them. */
	@media (height >= 480px) {
		:global(html[data-large-text]) .onboarding:not(.is-split) .dock-wrap {
			--dock-end: calc(16px + var(--safe-bottom) + var(--chrome-bottom));
			position: sticky;
			inset-block-end: 0;
			z-index: var(--z-sticky);
			margin-block: -8px calc(-1 * var(--dock-end));
			padding-block: 8px var(--dock-end);
			background: var(--doodle-surface);
		}
	}
</style>
