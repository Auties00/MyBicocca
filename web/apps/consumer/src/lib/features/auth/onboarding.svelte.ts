/* eslint-disable svelte/prefer-svelte-reactivity -- the courses map is replaced whole; the others are bookkeeping nothing renders */
import { SvelteSet } from 'svelte/reactivity';
import { v4 as randomUUID } from 'uuid';
import { ACCOUNTS_LOCK, holdOnboarding } from '#lib/data/orphans.ts';
import { CompassBearerAuthAuth, CompassError } from '@mybicocca/data-api/compass';
import { AffluencesError } from '@mybicocca/data-api/affluences';
import type { CoffeecAppApi } from '@mybicocca/data-api/coffeecapp';
import type { ElearningErrorCode, MoodleTokens } from '#lib/api/auth/moodleAuth.ts';
import { deviceClients } from '#lib/api/clients.ts';
import { liveTransport, type Transport } from '#lib/api/transport.ts';
import { normalizeUsername, preselectedCareerId, type Career } from '#lib/data/account.ts';
import { isOpenCareer, orderedCareers } from '#lib/data/careers.ts';
import { today } from '#lib/data/clock.svelte.ts';
import { accountStore } from '#lib/data/accountStore.ts';
import { withLock } from '#lib/data/locks.ts';
import { accountPrefix } from '#lib/data/keys.ts';
import { cache } from '#lib/data/query.svelte.ts';
import {
	session,
	type CareerScope,
	type VerifiedElearningSession,
	type VerifiedEsse3Session
} from '#lib/data/session.svelte.ts';
import { toDataError } from '#lib/data/errors.ts';
import { silent } from '#lib/data/silent.ts';
import type { SignInFailure } from '#lib/data/signIn.ts';
import { m } from '#lib/paraglide/messages.js';
import {
	CourseSelectionController,
	ElearningCoursesController,
	type CareerPicks
} from '#lib/features/courseSelection/controller.svelte.ts';
import type { SavedCourse } from '#lib/features/courseSelection/model.ts';
import { selectionStore } from '#lib/features/courseSelection/store.svelte.ts';
import type { ColorKey } from '#lib/features/calendars/colors.ts';
import { CalendarImport } from '#lib/features/calendars/importing.svelte.ts';
import type { SharedCalendar } from '#lib/features/calendars/link.ts';
import { careerCalendarId, entryId } from '#lib/features/calendars/model.ts';
import { externalCalendarsStore } from '#lib/features/calendars/store.svelte.ts';
import {
	requestCoffeecAppTokens,
	type CoffeecAppTokens
} from '#lib/features/coffeecapp/session.ts';
import { ITALY, normalizePhone } from '#lib/features/coffeecapp/phone.ts';
import { libraryLinks } from '#lib/features/library/account.svelte.ts';
import { asMensaLoginEmail } from '#lib/features/mensa/model.ts';
import { consumePendingPasswordReset } from '#lib/features/mensa/passwordReset.ts';
import { appLock, type LockTimeout } from '#lib/features/settings/lock/appLock.svelte.ts';
import { toIsoDate } from '#lib/format/days.ts';
import { MoodleSignIn } from './moodleSignIn.ts';
import { settleTaken } from './moodleHandoffStore.ts';
import { dropReturn } from './signInDocument.ts';

export type OnboardingMode = 'first_launch' | 'add_account';

export type OnboardingStep =
	| 'welcome'
	| 'language'
	| 'theme'
	| 'esse3'
	| 'career'
	| 'courses'
	| 'elearning'
	| 'elearning_courses'
	| 'friends'
	| 'affluences'
	| 'mensa'
	| 'coffeecapp'
	| 'protection'
	| 'complete'
	| 'optional_services';

export type ServiceStepStatus = 'idle' | 'loading' | 'awaiting_action' | 'connected' | 'skipped';

export type AffluencesBookings = 'unchecked' | 'checking' | 'link_sent' | 'none' | 'unknown';

export type ProtectionStage = 'ask_lock' | 'ask_timeout';

/** The theme step's two pages, as on Android: the palette, then light or dark. */
export type ThemeStage = 'palette' | 'brightness';

export const AFFLUENCES_CHECK_TIMEOUT_MS = 8_000;

export const FIRST_LAUNCH_STEPS: readonly OnboardingStep[] = [
	'welcome',
	'language',
	'theme',
	'esse3',
	'career',
	'courses',
	'elearning',
	'elearning_courses',
	'friends',
	'mensa',
	'affluences',
	'coffeecapp',
	'protection',
	'complete'
];

export const ADD_ACCOUNT_STEPS: readonly OnboardingStep[] = [
	'esse3',
	'career',
	'courses',
	'elearning',
	'elearning_courses',
	'friends',
	'optional_services'
];

/**
 * The shape of `MoodleResumeProgress`: a page of another build (one deployed while a sign-in was
 * open) leaves a progress this page can't read, which it then ignores. One more on every change.
 */
const MOODLE_PROGRESS_VERSION = 2;

/**
 * What the onboarding keeps over the E-Learning sign-in, for a tab that loads it again (see
 * `moodleHandoffStore.ts`): the Esse3 sign-in, the careers and the courses picked, the years on screen.
 */
export interface MoodleResumeProgress {
	version: typeof MOODLE_PROGRESS_VERSION;
	mode: OnboardingMode;
	accountId: string;
	esse3Email: string;
	esse3: VerifiedEsse3Session;
	picked: number[];
	coursesCareerId: number | null;
	courseYears: Record<number, number>;
	/** Each picked career's selection, and the years of it that were read. */
	courses: Record<number, { selection: SavedCourse[]; years: number[] }>;
}

/**
 * How a load that came back from the E-Learning sign-in went; `elsewhere`, the sign-in (and the setup
 * with it) ended in another tab; `unanswered`, the browser did not give what is kept, which stays for
 * the page loaded again.
 */
export type MoodleResume = 'none' | 'restored' | 'failed' | 'elsewhere' | 'unanswered';

/** A friend's calendar picked in onboarding, added to the calendar once the account is saved. */
export interface StagedCalendar {
	/** The link's fragment: the same link twice is one calendar. */
	fragment: string;
	calendar: SharedCalendar;
	programName: string | null;
	colorKey: ColorKey | null;
}

export const PROTECTION_TIMEOUT_OPTIONS: readonly LockTimeout[] = [0, 1, 5, 15];

/** Validates the university username or full email before contacting Esse3. */
export function isValidUniversityEmail(raw: string): boolean {
	const trimmed = raw.trim();
	if (trimmed === '' || /\s/.test(trimmed)) return false;
	if (!trimmed.includes('@')) return true;
	const parts = trimmed.split('@');
	return (
		parts.length === 2 &&
		parts[0].length > 0 &&
		parts[1].includes('.') &&
		!parts[1].startsWith('.') &&
		!parts[1].endsWith('.')
	);
}

/** A page's share of its step's progress segment: how far through `pages` the one on screen is. */
function pageFill(pages: readonly number[], shown: number | undefined): number {
	const index = shown === undefined ? -1 : pages.indexOf(shown);
	return pages.length <= 1 || index < 0 ? 1 : (index + 1) / pages.length;
}

/** How the services are reached before the account exists: the demo's fixtures in the demo. */
async function deviceTransport(): Promise<Transport> {
	return __DEMO__ ? (await import('#lib/demo/transport.ts')).demoTransport : liveTransport;
}

/**
 * Forgets what a staged account left in the cache, unless an account of that id has been committed
 * meanwhile: the same setup finished in another tab, whose account's pages these are now. Read and
 * removed under the lock commits take, so no commit lands between the two. Storage that fails or gives
 * no answer, or a lock not had, keeps them; what no account owns goes at a later start (orphans.ts).
 */
async function forgetStaged(accountId: string): Promise<void> {
	await withLock(ACCOUNTS_LOCK, async () => {
		const { accounts, incomplete } = await accountStore.accounts();
		if (incomplete.includes(accountId) || accounts.some(({ id }) => id === accountId)) return;
		await cache.remove(accountPrefix(accountId));
	}).catch(() => undefined);
}

export class OnboardingController {
	readonly mode: OnboardingMode;
	readonly steps: readonly OnboardingStep[];
	readonly trackedSteps: readonly OnboardingStep[];

	stepIndex = $state(0);
	direction = $state<1 | -1>(1);
	themeStage = $state<ThemeStage>('palette');
	/** The year on screen of each career's courses, by career id: the first while none is chosen. */
	courseYears = $state<Record<number, number>>({});
	/** The year on screen of the e-learning courses: the first while none is chosen. */
	elearningYear = $state<number>();

	// ESSE3 staged state
	esse3Email = $state('');
	esse3Password = $state('');
	esse3EmailInvalid = $state(false);
	esse3Status = $state<ServiceStepStatus>('idle');
	esse3Failure = $state<SignInFailure | null>(null);
	verifiedEsse3 = $state.raw<VerifiedEsse3Session | null>(null);

	// Careers and courses staged state
	/** The careers to set up, by id: the open ones to start with. */
	readonly #picked = new SvelteSet<number>();
	/** The career whose courses the Courses step shows. */
	coursesCareerId = $state<number | null>(null);
	/** A list of courses per career of the account, each loaded once its career is picked. */
	#courses = $state.raw<ReadonlyMap<number, CourseSelectionController>>(new Map());
	/** Stands in while no career is known: an empty list. */
	readonly #noCourses = new CourseSelectionController();
	readonly spaces = new ElearningCoursesController();
	/** The id the account is staged under and committed with, so its cached reads carry over. */
	#accountId = randomUUID();
	/** Ends the mark that the staged account is under way, which every tab's sweep spares (orphans.ts). */
	#releaseStaged = holdOnboarding(this.#accountId);
	readonly #scopes = new Map<number, Promise<CareerScope | undefined>>();
	/** Each career's courses as they load, so a career is read once unless asked again. */
	readonly #loads = new Map<number, Promise<void>>();
	#committed = false;

	// Friends' shared calendars staged state
	/** The calendar a link opened, shown for the student to add or not. */
	friendImport = $state.raw<CalendarImport | null>(null);
	sharedCalendars = $state.raw<StagedCalendar[]>([]);

	// E-Learning staged state
	elearningStatus = $state<ServiceStepStatus>('idle');
	elearningError = $state<SignInFailure | ElearningErrorCode | 'not_answering' | null>(null);
	verifiedElearning = $state.raw<VerifiedElearningSession | null>(null);

	// Affluences staged state
	affluencesEmail = $state('');
	affluencesStatus = $state<ServiceStepStatus>('idle');
	affluencesBookings = $state<AffluencesBookings>('unchecked');
	affluencesCheckedEmail = $state('');
	affluencesNoBookingsEmail = $state<string | null>(null);
	affluencesEditingEmail = $state(false);
	affluencesUuid = $state<string | null>(null);
	affluencesNotOpened = $state(false);
	affluencesError = $state<string | null>(null);
	affluencesLinked = $state.raw<{ email: string; authToken: string } | null>(null);

	// Mensa staged state
	mensaEmail = $state('');
	mensaPassword = $state('');
	mensaStatus = $state<ServiceStepStatus>('idle');
	mensaError = $state<string | null>(null);
	mensaBadCredentials = $state(false);
	mensaTemporaryPassword = $state(false);
	mensaPasswordChanging = $state(false);
	mensaPasswordChangeFailed = $state(false);
	compassToken = $state<string | null>(null);
	#mensaSignedInPassword = '';

	// CoffeecApp staged state: the session is saved with the account
	coffeecAppPhone = $state('');
	coffeecAppRegion = $state<string>(ITALY.iso);
	coffeecAppPassword = $state('');
	coffeecAppPhoneInvalid = $state(false);
	coffeecAppStatus = $state<ServiceStepStatus>('idle');
	coffeecAppBadCredentials = $state(false);
	coffeecAppError = $state<string | null>(null);
	coffeecAppTokens = $state.raw<CoffeecAppTokens | null>(null);

	// Web AppLock protection draft (FirstLaunch only)
	protectionStage = $state<ProtectionStage>('ask_lock');
	protectionEnabled = $state(false);
	protectionPin = $state('');
	protectionTimeout = $state<LockTimeout>(5);

	// Final commit state
	committing = $state(false);
	commitError = $state<string | null>(null);

	// Active modal sheets
	esse3ModalOpen = $state(false);
	moodleModalOpen = $state(false);
	/** The state the browser did not answer for: the tab and its address still name it. */
	#unanswered = $state<string>();
	/** The sign-in's tab, opened inside the user's click. */
	moodlePopup: Window | null = null;
	/** This tab's E-Learning sign-ins, the progress kept for each; with no window, the sheet says so. */
	readonly moodle = new MoodleSignIn(
		() => this.moodleProgress(),
		() => this.#noWindow()
	);
	affluencesModalOpen = $state(false);
	mensaModalOpen = $state(false);
	mensaSignUpOpen = $state(false);
	coffeecAppModalOpen = $state(false);
	pinModalOpen = $state(false);
	/** Makes the PIN's window anew for every opening, so each one starts blank. */
	pinRun = $state(0);

	constructor(mode: OnboardingMode) {
		this.mode = mode;
		this.steps = mode === 'first_launch' ? FIRST_LAUNCH_STEPS : ADD_ACCOUNT_STEPS;
		this.trackedSteps = mode === 'first_launch' ? this.steps.slice(1) : this.steps;
		/* The demo's tour signs in as the demo student, whose credentials it fills in. */
		if (__DEMO__) {
			void import('#lib/demo/tokens.ts').then(({ DEMO_USERNAME, DEMO_PASSWORD }) => {
				this.esse3Email ||= DEMO_USERNAME;
				this.esse3Password ||= DEMO_PASSWORD;
			});
		}
	}

	get step(): OnboardingStep {
		return this.steps[this.stepIndex];
	}

	get trackedIndex(): number {
		return this.trackedSteps.indexOf(this.step);
	}

	readonly normalizedEmail: string = $derived(
		this.verifiedEsse3?.username ??
			(this.esse3Email.trim() ? normalizeUsername(this.esse3Email.trim().toLowerCase()) : '')
	);

	/** The verified account's careers, in the order every career control lists them. */
	readonly careers: Career[] = $derived(orderedCareers(this.verifiedEsse3?.careers ?? []));

	/** The careers to set up, in list order. */
	readonly pickedCareers: Career[] = $derived(
		this.careers.filter((career) => this.#picked.has(career.id))
	);

	/** The courses the Courses step shows: those of the career on screen. */
	get courses(): CourseSelectionController {
		return this.coursesOf(this.coursesCareerId);
	}

	coursesOf(careerId: number | null): CourseSelectionController {
		return (careerId === null ? undefined : this.#courses.get(careerId)) ?? this.#noCourses;
	}

	/** What every picked career would save, its courses loaded or not. */
	readonly #selections: SavedCourse[][] = $derived(
		this.pickedCareers.map((career) => this.coursesOf(career.id).selection)
	);

	readonly effectiveAffluencesEmail: string = $derived(
		this.affluencesEmail.trim() || this.normalizedEmail
	);

	readonly effectiveMensaEmail: string = $derived(this.mensaEmail.trim() || this.normalizedEmail);

	readonly canGoBack: boolean = $derived(
		this.stepIndex > 0 ||
			(this.step === 'protection' && this.protectionStage === 'ask_timeout') ||
			(this.step === 'theme' && this.themeStage === 'brightness')
	);

	readonly hasInFlightWork: boolean = $derived(
		this.esse3Status === 'loading' ||
			this.elearningStatus === 'loading' ||
			this.affluencesStatus === 'loading' ||
			this.mensaStatus === 'loading' ||
			this.mensaPasswordChanging ||
			this.coffeecAppStatus === 'loading' ||
			this.committing
	);

	/** Progress value (0..1) for segment index `idx` in the segmented progress bar. */
	segmentFill(idx: number): number {
		const active = this.trackedIndex;
		if (active < 0) return 0;
		if (idx < active) return 1;
		if (idx > active) return 0;
		if (this.step === 'protection') {
			return this.protectionStage === 'ask_lock' ? 0.5 : 1;
		}
		if (this.step === 'theme') return this.themeStage === 'palette' ? 0.5 : 1;
		/* The years of the courses fill their segment one after the other, as on Android. */
		if (this.step === 'courses') return pageFill(this.courseYearsOf(), this.shownCourseYear());
		if (this.step === 'elearning_courses') {
			return pageFill(this.elearningYears, this.shownElearningYear());
		}
		return 1;
	}

	/** The years of a career's courses, as the plan names them before any is read. */
	courseYearsOf(careerId: number | null = this.coursesCareerId): number[] {
		return this.coursesOf(careerId).planGroups.map((group) => group.courseYear);
	}

	/** The year of a career's courses on screen: the one chosen, else the first. */
	shownCourseYear(careerId: number | null = this.coursesCareerId): number | undefined {
		const years = this.courseYearsOf(careerId);
		const chosen = this.courseYears[careerId ?? 0];
		return chosen !== undefined && years.includes(chosen) ? chosen : years[0];
	}

	/** Before the plan is read any year is kept: `shownCourseYear` drops one the plan doesn't have. */
	showCourseYear(year: number, careerId: number | null = this.coursesCareerId): void {
		const unread = this.coursesOf(careerId).plan === undefined;
		if (unread || this.courseYearsOf(careerId).includes(year))
			this.courseYears[careerId ?? 0] = year;
	}

	/** The years of the picked courses the e-learning step goes through. */
	get elearningYears(): number[] {
		return this.spaces.plannedYears.map((year) => year.courseYear);
	}

	shownElearningYear(): number | undefined {
		const years = this.elearningYears;
		const chosen = this.elearningYear;
		return chosen !== undefined && years.includes(chosen) ? chosen : years[0];
	}

	showElearningYear(year: number): void {
		if (this.elearningYears.includes(year)) this.elearningYear = year;
	}

	/** Continue on the theme step: from the palette to light or dark, then on. */
	continueTheme(): void {
		if (this.step !== 'theme') return;
		if (this.themeStage === 'palette') this.themeStage = 'brightness';
		else this.next();
	}

	/**
	 * Whether a step is part of this run: the careers only when there are several to choose from,
	 * the e-learning courses only once e-learning is connected and some course is selected to look
	 * up.
	 */
	#shows(step: OnboardingStep): boolean {
		if (step === 'career') return this.careers.length > 1;
		// A PIN in place is kept: it may well guard an account this start couldn't read (session's
		// `accountsUnread`), and another student's would open it.
		if (step === 'protection') return !appLock.enabled;
		if (step !== 'elearning_courses') return true;
		return (
			this.elearningStatus === 'connected' &&
			this.#selections.some((selection) => selection.length > 0)
		);
	}

	/** The steps this run shows on the way to `step`, as the student came through them. */
	stepsBefore(step: OnboardingStep): OnboardingStep[] {
		return this.steps.slice(0, Math.max(0, this.steps.indexOf(step))).filter((s) => this.#shows(s));
	}

	next(): void {
		let index = this.stepIndex + 1;
		while (index < this.steps.length - 1 && !this.#shows(this.steps[index])) index += 1;
		if (index < this.steps.length) {
			this.direction = 1;
			this.stepIndex = index;
			this.#entered();
		}
	}

	/** The E-Learning sheet, and a failure it shows, belong to its step: they close as it is left. */
	#leftStep(): void {
		if (this.step !== 'elearning' && this.moodleModalOpen && this.elearningStatus !== 'loading') {
			this.moodleModalOpen = false;
		}
	}

	back(): void {
		if (this.hasInFlightWork) return;
		if (this.step === 'protection' && this.protectionStage === 'ask_timeout') {
			this.protectionStage = 'ask_lock';
			return;
		}
		if (this.step === 'theme' && this.themeStage === 'brightness') {
			this.themeStage = 'palette';
			return;
		}
		if (this.step === 'friends' && this.friendImport !== null) {
			this.closeSharedCalendar();
			return;
		}
		let index = this.stepIndex - 1;
		while (index > 0 && !this.#shows(this.steps[index])) index -= 1;
		if (index >= 0) {
			this.direction = -1;
			this.stepIndex = index;
			this.#leftStep();
			/* Back into the theme step: on its last page, as Android comes back to it. */
			if (this.step === 'theme') this.themeStage = 'brightness';
		}
	}

	jumpTo(target: OnboardingStep): void {
		const idx = this.steps.indexOf(target);
		if (idx === -1) return;
		this.direction = idx >= this.stepIndex ? 1 : -1;
		this.stepIndex = idx;
		if (target === 'theme') this.themeStage = this.direction === 1 ? 'palette' : 'brightness';
		this.#entered();
	}

	#entered(): void {
		if (this.step === 'theme' && this.direction === 1) this.themeStage = 'palette';
		if (this.step === 'courses') void this.loadCourses();
		else if (this.step === 'elearning_courses') void this.loadSpaces();
		/* Whether the sign-in's state can be kept is known by the time it is opened. */
		else if (this.step === 'elearning') this.moodle.prepare();
		this.#leftStep();
	}

	/** The staged account as a scope for one of its careers, its clients built once per career. */
	#stagedScope(careerId: number): Promise<CareerScope | undefined> {
		const esse3 = this.verifiedEsse3;
		if (esse3 === null) return Promise.resolve(undefined);
		let scope = this.#scopes.get(careerId);
		if (scope === undefined) {
			scope = session
				.stagedScope(this.#accountId, careerId, esse3, () => this.verifiedElearning)
				.catch(() => undefined);
			this.#scopes.set(careerId, scope);
		}
		return scope;
	}

	/** One list of courses per career of the account; those already made are kept. */
	#listCareers(careers: readonly Career[]): void {
		this.#courses = new Map(
			careers.map((career) => [
				career.id,
				this.#courses.get(career.id) ?? new CourseSelectionController()
			])
		);
	}

	/** Loads a career's courses once; again after a failure, or when `again` asks. */
	#loadCareer(careerId: number, again = false): Promise<void> {
		const courses = this.#courses.get(careerId);
		if (courses === undefined) return Promise.resolve();
		const known = this.#loads.get(careerId);
		if (known !== undefined && !again && courses.error === undefined) return known;
		/* Year by year, as Android loads them: the year on screen first, only the courses still to take. */
		const load = this.#stagedScope(careerId).then((scope) =>
			scope === undefined
				? undefined
				: courses.loadYears(scope, () => this.shownCourseYear(careerId), { withoutPassed: true })
		);
		this.#loads.set(careerId, load);
		return load;
	}

	/**
	 * Loads the courses of every picked career: the one on screen first, then the others one after
	 * the other, so Esse3's quota of requests serves the list the student is looking at.
	 */
	async loadCourses(again = false): Promise<void> {
		const shown = this.coursesCareerId;
		if (shown !== null && this.#picked.has(shown)) await this.#loadCareer(shown, again);
		for (const career of this.pickedCareers) {
			if (career.id !== shown) await this.#loadCareer(career.id);
		}
	}

	/** Shows another picked career's courses, read first if they aren't yet. */
	showCourses(careerId: number): void {
		if (!this.#picked.has(careerId)) return;
		this.coursesCareerId = careerId;
		void this.#loadCareer(careerId);
	}

	/**
	 * The spaces of the courses selected in every picked career, a year at a time, the year on
	 * screen first. The same selection again keeps what was found, unless `again`.
	 */
	async loadSpaces(again = false): Promise<void> {
		const careers = this.pickedCareers;
		await Promise.all(careers.map((career) => this.#loadCareer(career.id)));
		const parts = await Promise.all(
			careers.map(async (career) => ({
				scope: await this.#stagedScope(career.id),
				selection: this.coursesOf(career.id).selection,
				courses: this.coursesOf(career.id).courses
			}))
		);
		await this.spaces.loadYears(
			parts.flatMap(({ scope, selection, courses }): CareerPicks[] =>
				scope !== undefined && selection.length > 0 ? [{ scope, selection, courses }] : []
			),
			() => this.shownElearningYear(),
			again
		);
	}

	isPicked(careerId: number): boolean {
		return this.#picked.has(careerId);
	}

	/**
	 * Picks a career to set up, or leaves it out. A career picked starts loading its courses at
	 * once; the Courses step opens on the first one picked.
	 */
	pickCareer(careerId: number, picked: boolean): void {
		if (picked === this.#picked.has(careerId)) return;
		if (picked) this.#picked.add(careerId);
		else this.#picked.delete(careerId);
		if (this.coursesCareerId === null || !this.#picked.has(this.coursesCareerId)) {
			this.coursesCareerId = this.pickedCareers[0]?.id ?? null;
		}
		if (picked) void this.loadCourses();
	}

	confirmCareers(): void {
		if (this.pickedCareers.length === 0) return;
		if (this.step === 'career') this.next();
	}

	/** Opens the preview of a friend's shared calendar from its link's fragment. */
	async openSharedCalendar(fragment: string): Promise<void> {
		const career = this.pickedCareers[0] ?? this.careers[0];
		const scope = career && (await this.#stagedScope(career.id));
		if (scope === undefined) return;
		this.friendImport = new CalendarImport(
			fragment,
			scope,
			this.sharedCalendars.map((staged) => staged.colorKey),
			toIsoDate(today.current)
		);
	}

	closeSharedCalendar(): void {
		this.friendImport = null;
	}

	/** Keeps the calendar on screen, to add with the account; the same link again replaces it. */
	keepSharedCalendar(): boolean {
		const preview = this.friendImport;
		const calendar = preview?.calendar;
		if (!preview || !calendar) return false;
		const staged: StagedCalendar = {
			fragment: preview.fragment,
			calendar: { ...calendar, name: preview.name.trim() || calendar.name },
			programName: preview.programName,
			colorKey: preview.colorKey
		};
		this.sharedCalendars = [
			...this.sharedCalendars.filter((item) => item.fragment !== staged.fragment),
			staged
		];
		this.friendImport = null;
		return true;
	}

	dropSharedCalendar(fragment: string): void {
		this.sharedCalendars = this.sharedCalendars.filter((item) => item.fragment !== fragment);
	}

	/** Stages the account under another id: the mark moves with it. */
	#stage(accountId: string): void {
		this.#releaseStaged();
		this.#accountId = accountId;
		this.#releaseStaged = holdOnboarding(accountId);
	}

	/**
	 * Forgets what a sign-in never committed left in the cache, and the progress kept for the sign-in;
	 * not while this tab is at the sign-in itself, which comes back to both.
	 */
	dispose(): void {
		if (!this.#committed && !this.moodle.leaving) {
			void forgetStaged(this.#accountId);
			/* Given up: a tab waiting on this setup waits for nothing. */
			void settleTaken(false);
		}
		this.#releaseStaged();
		this.moodle.finished();
	}

	async submitEsse3(): Promise<boolean> {
		if (this.esse3Status === 'loading') return false;
		if (!isValidUniversityEmail(this.esse3Email)) {
			this.esse3EmailInvalid = true;
			return false;
		}
		this.esse3EmailInvalid = false;
		this.esse3Failure = null;
		this.esse3Status = 'loading';

		const previousUsername = this.verifiedEsse3?.username;
		const result = await session.verifyEsse3(this.esse3Email, this.esse3Password, {
			/* The demo account is signed in already: its tour signs into it again. */
			allowDuplicate: __DEMO__
		});

		if (!result.ok) {
			this.esse3Status = 'idle';
			this.esse3Failure = result.reason;
			return false;
		}

		// Clear downstream sessions if the student went back and signed in with a different identity.
		if (previousUsername && previousUsername !== result.session.username) {
			void forgetStaged(this.#accountId);
			this.#stage(randomUUID());
			this.moodle.finished();
			this.#scopes.clear();
			this.#loads.clear();
			this.#courses = new Map();
			this.#picked.clear();
			this.coursesCareerId = null;
			this.friendImport = null;
			this.sharedCalendars = [];
			this.verifiedElearning = null;
			this.elearningStatus = 'idle';
			this.elearningError = null;
			this.affluencesEmail = '';
			this.affluencesBookings = 'unchecked';
			this.affluencesCheckedEmail = '';
			this.affluencesNoBookingsEmail = null;
			this.affluencesEditingEmail = false;
			this.affluencesLinked = null;
			this.affluencesUuid = null;
			this.affluencesStatus = 'idle';
		}

		this.useEsse3(result.session);
		this.esse3Status = 'connected';
		this.esse3Password = '';
		this.esse3ModalOpen = false;
		/* The picked careers' courses load while the student looks at them: Esse3 takes seconds. */
		void this.loadCourses();
		if (this.step === 'esse3') this.next();
		return true;
	}

	/**
	 * Takes the verified Esse3 sign-in and its careers: a list of courses for each, the open ones
	 * picked (else the likeliest one), a choice already made kept.
	 */
	useEsse3(verified: VerifiedEsse3Session): void {
		this.verifiedEsse3 = verified;
		const careers = verified.careers;
		this.#listCareers(careers);
		const known = new Set(careers.map((career) => career.id));
		for (const id of [...this.#picked]) if (!known.has(id)) this.#picked.delete(id);
		if (this.#picked.size === 0 && careers.length > 0) {
			const open = careers.filter(isOpenCareer);
			if (open.length === 0) this.#picked.add(preselectedCareerId(careers));
			for (const career of open) this.#picked.add(career.id);
		}
		if (this.coursesCareerId === null || !this.#picked.has(this.coursesCareerId)) {
			this.coursesCareerId = this.pickedCareers[0]?.id ?? null;
		}
	}

	/**
	 * Opens E-Learning authentication from a user click by launching `/login/moodle-remote`
	 * synchronously in a new browser tab inside the same click gesture. The demo signs in with
	 * its own tokens.
	 */
	openMoodleAuth(): void {
		this.elearningError = null;
		if (__DEMO__) {
			void import('#lib/demo/transport.ts').then((demo) =>
				this.completeElearning(demo.demoMoodleTokens())
			);
			return;
		}
		this.moodlePopup = this.moodle.launch();
		this.moodleModalOpen = true;
	}

	/** A sign-in that failed, or whose tokens could not be taken: its states forgotten, said by code. */
	failMoodle(code: ElearningErrorCode | 'unknown'): void {
		this.moodlePopup = null;
		this.moodle.forget();
		this.elearningStatus = 'idle';
		this.elearningError = code;
		this.moodleModalOpen = true;
	}

	/**
	 * The sign-in left without signing in: the step as it was, its sheet closed, as when this tab comes
	 * back from one. Its state stays, for the next.
	 */
	leftMoodle(): void {
		if (this.elearningStatus === 'loading' || this.elearningStatus === 'connected') return;
		this.moodlePopup = null;
		this.moodleModalOpen = false;
	}

	/** No window for the sign-in, and nothing kept for this tab to go there itself: said plainly. */
	#noWindow(): void {
		this.moodlePopup = null;
		this.elearningStatus = 'idle';
		this.elearningError = 'no_window';
		this.moodleModalOpen = true;
	}

	/** What a tab loading the onboarding again needs to go on from the E-Learning step. */
	moodleProgress(): MoodleResumeProgress | undefined {
		const esse3 = this.verifiedEsse3;
		if (esse3 === null) return undefined;
		return {
			version: MOODLE_PROGRESS_VERSION,
			mode: this.mode,
			accountId: this.#accountId,
			esse3Email: this.esse3Email,
			esse3,
			picked: [...this.#picked],
			coursesCareerId: this.coursesCareerId,
			courseYears: { ...this.courseYears },
			courses: Object.fromEntries(
				this.pickedCareers.map((career) => {
					const courses = this.coursesOf(career.id);
					return [
						career.id,
						{ selection: courses.selection, years: [...courses.loadedYears] }
					] as const;
				})
			)
		};
	}

	/**
	 * Goes on from where a sign-in left this tab (`state`, from the address): it takes the progress
	 * sealed under the state and puts the onboarding back on the E-Learning step as it was; then the
	 * failure the sign-in reported (`error`), or the tokens it left, finishing the step as the channel
	 * would. Each is taken once: loading again with nothing left is an onboarding like any other.
	 */
	async resumeMoodle(state: string | null, errorCode: string | null = null): Promise<MoodleResume> {
		if (!state) return 'none';
		this.moodleModalOpen = true;
		this.elearningStatus = 'loading';
		const { progress, tokens, error, elsewhere, unanswered } = await this.moodle.resume(
			state,
			errorCode,
			(kept) => kept.version === MOODLE_PROGRESS_VERSION && kept.mode === this.mode
		);
		if (unanswered) {
			this.elearningStatus = 'idle';
			this.elearningError = 'not_answering';
			this.#unanswered = state;
			return 'unanswered';
		}
		/* Nothing is staged here: the account is the other tab's, and so are its pages. */
		if (elsewhere) {
			this.elearningStatus = 'idle';
			this.moodleModalOpen = false;
			return 'elsewhere';
		}
		if (progress === undefined) {
			this.elearningStatus = 'idle';
			this.moodleModalOpen = error !== null;
			this.elearningError = error;
			return 'none';
		}
		this.#restoreProgress(progress);
		if (tokens === undefined) {
			/* Back from the sign-in without signing in: the step as it was, its sheet closed. */
			this.elearningStatus = 'idle';
			this.elearningError = error;
			this.moodleModalOpen = error !== null;
			return error === null ? 'restored' : 'failed';
		}
		void this.completeElearning(tokens);
		return 'restored';
	}

	/**
	 * "Retry" on a sign-in that failed: another one. Not where the browser did not answer: the setup is
	 * still kept, and the page loaded again asks for it anew.
	 */
	retryMoodle(reload: () => void = () => location.reload()): void {
		if (this.elearningError === 'not_answering') reload();
		else this.openMoodleAuth();
	}

	/**
	 * The dialog saying that the browser did not answer was closed instead: true, once, and the state is
	 * named no more, for a setup from the start. What was kept goes in its time.
	 */
	unansweredLeft(): boolean {
		if (this.#unanswered === undefined || this.moodleModalOpen) return false;
		dropReturn(this.#unanswered);
		this.#unanswered = undefined;
		return true;
	}

	/**
	 * Takes the tokens a sign-in sealed for a state this onboarding opened: woken by the sign-in, or
	 * on coming back to the tab. Once only, whichever comes first.
	 */
	async claimMoodleTokens(): Promise<boolean> {
		if (this.elearningStatus === 'connected' || this.elearningStatus === 'loading') return false;
		const tokens = await this.moodle.claim();
		if (tokens === undefined) return false;
		if (tokens === 'failed') {
			this.failMoodle('signin_failed');
			return false;
		}
		this.moodleModalOpen = true;
		void this.completeElearning(tokens);
		return true;
	}

	#restoreProgress(progress: MoodleResumeProgress): void {
		this.#stage(progress.accountId);
		this.esse3Email = progress.esse3Email;
		this.#picked.clear();
		for (const id of progress.picked) this.#picked.add(id);
		this.useEsse3(progress.esse3);
		this.esse3Status = 'connected';
		if (progress.coursesCareerId !== null && this.#picked.has(progress.coursesCareerId)) {
			this.coursesCareerId = progress.coursesCareerId;
		}
		this.courseYears = { ...progress.courseYears };
		for (const [id, { selection, years }] of Object.entries(progress.courses)) {
			this.coursesOf(Number(id)).restore(selection, years);
		}
		this.jumpTo('elearning');
	}

	async completeElearning(tokens: MoodleTokens): Promise<boolean> {
		this.moodlePopup = null;
		this.elearningStatus = 'loading';
		this.elearningError = null;
		const result = await session.verifyElearning(tokens);
		this.moodle.forget();
		if (!result.ok) {
			this.elearningStatus = 'idle';
			this.elearningError = result.reason;
			return false;
		}
		this.verifiedElearning = result.session;
		this.elearningStatus = 'connected';
		this.moodleModalOpen = false;
		if (this.step === 'elearning') this.next();
		return true;
	}

	/** Returns true if an existing signed-in account on this browser already has a valid Affluences link. */
	hasExistingAffluencesLink(): boolean {
		return session.accounts.some((acc) => {
			const link = libraryLinks.of(acc);
			return Boolean(link?.auth && !link.expired);
		});
	}

	/** Prepares and opens the Affluences modal, skipping the email link when already linked. */
	openAffluencesModal(editingEmail = false): void {
		this.affluencesError = null;
		this.affluencesNoBookingsEmail = null;
		this.affluencesEditingEmail = editingEmail;
		if (!editingEmail && (this.affluencesLinked || this.hasExistingAffluencesLink())) {
			this.affluencesStatus = 'connected';
		} else if (editingEmail && this.affluencesStatus === 'awaiting_action') {
			this.affluencesStatus = 'idle';
		}
		this.affluencesModalOpen = true;
	}

	/** Opens the Affluences sign-in and asks for its link: the e-mail goes out only on this click. */
	signInWithAffluences(): void {
		this.openAffluencesModal(false);
		void this.checkAffluencesBookings();
	}

	/**
	 * Asks Affluences for the sign-in link once per address. Those with bookings find the link in
	 * their inbox; for the rest, the modal says there is nothing to link.
	 */
	async checkAffluencesBookings(): Promise<void> {
		if (this.step !== 'affluences') return;
		if (this.affluencesBookings !== 'unchecked') return;
		if (this.affluencesLinked || this.hasExistingAffluencesLink()) {
			this.affluencesStatus = 'connected';
			return;
		}
		if (this.affluencesStatus !== 'idle') return;
		const email = this.effectiveAffluencesEmail;
		if (!email) return;

		this.affluencesBookings = 'checking';
		this.affluencesCheckedEmail = email;
		this.affluencesStatus = 'loading';

		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			const timeoutPromise = new Promise<never>((_, reject) => {
				timer = setTimeout(
					() => reject(new Error('affluences_check_timeout')),
					AFFLUENCES_CHECK_TIMEOUT_MS
				);
			});
			const clients = deviceClients(liveTransport);
			const res = await Promise.race([
				(async () => {
					const deviceAuth = await libraryLinks.deviceAuth(clients.affluences);
					return await clients.affluences.account.requestEmailValidation({ email }, deviceAuth);
				})(),
				timeoutPromise
			]);
			this.affluencesUuid = res.requestUuid;
			this.affluencesBookings = 'link_sent';
			this.affluencesStatus = 'awaiting_action';
		} catch (err) {
			this.affluencesStatus = 'idle';
			if (err instanceof AffluencesError && err.code === AffluencesError.NotFound) {
				this.affluencesBookings = 'none';
				this.affluencesNoBookingsEmail = email;
			} else {
				this.affluencesBookings = 'unknown';
			}
		} finally {
			clearTimeout(timer);
		}
	}

	async sendAffluencesLink(emailOverride?: string): Promise<boolean> {
		const email = (emailOverride ?? this.effectiveAffluencesEmail).trim();
		if (!email || this.affluencesStatus === 'loading') return false;
		this.affluencesEmail = email === this.normalizedEmail ? '' : email;
		this.affluencesStatus = 'loading';
		this.affluencesError = null;
		this.affluencesNoBookingsEmail = null;
		this.affluencesNotOpened = false;
		try {
			const clients = deviceClients(liveTransport);
			const deviceAuth = await libraryLinks.deviceAuth(clients.affluences);
			const res = await clients.affluences.account.requestEmailValidation({ email }, deviceAuth);
			this.affluencesUuid = res.requestUuid;
			this.affluencesCheckedEmail = email;
			this.affluencesBookings = 'link_sent';
			this.affluencesEditingEmail = false;
			this.affluencesStatus = 'awaiting_action';
			return true;
		} catch (err) {
			if (err instanceof AffluencesError && err.code === AffluencesError.NotFound) {
				this.affluencesNoBookingsEmail = email;
				this.affluencesCheckedEmail = email;
				this.affluencesBookings = 'none';
				this.affluencesEditingEmail = false;
				this.affluencesStatus = 'idle';
				return false;
			}
			this.affluencesStatus = this.affluencesUuid ? 'awaiting_action' : 'idle';
			this.affluencesError = err instanceof Error ? err.message : 'Unable to send link.';
			return false;
		}
	}

	async verifyAffluencesLink(silent = false): Promise<boolean> {
		const email = this.effectiveAffluencesEmail;
		const uuid = this.affluencesUuid;
		if (!email || !uuid) return false;
		if (!silent) {
			this.affluencesStatus = 'loading';
			this.affluencesError = null;
			this.affluencesNotOpened = false;
		}
		try {
			const clients = deviceClients(liveTransport);
			const deviceAuth = await libraryLinks.deviceAuth(clients.affluences);
			const poll = await clients.affluences.account.pollEmailValidation(uuid, deviceAuth);
			if (poll.authToken) {
				this.affluencesLinked = { email, authToken: poll.authToken };
				this.affluencesUuid = null;
				this.affluencesStatus = 'connected';
				this.affluencesNotOpened = false;
				return true;
			}
			if (!silent) {
				this.affluencesStatus = 'awaiting_action';
				this.affluencesNotOpened = true;
			}
			return false;
		} catch (err) {
			if (err instanceof AffluencesError && err.code === AffluencesError.NotValidatedYet) {
				if (!silent) {
					this.affluencesStatus = 'awaiting_action';
					this.affluencesNotOpened = true;
				}
				return false;
			}
			if (!silent) {
				this.affluencesStatus = 'awaiting_action';
				this.affluencesError = err instanceof Error ? err.message : 'Verification failed.';
			}
			return false;
		}
	}

	skipAffluences(): void {
		this.affluencesStatus = 'skipped';
		this.affluencesModalOpen = false;
		if (this.step === 'affluences') this.next();
	}

	async submitMensa(emailOverride?: string, passwordOverride?: string): Promise<boolean> {
		const rawEmail = (emailOverride ?? this.effectiveMensaEmail).trim();
		const password = passwordOverride ?? this.mensaPassword;
		if (!rawEmail || !password || this.mensaStatus === 'loading') return false;

		this.mensaStatus = 'loading';
		this.mensaError = null;
		this.mensaBadCredentials = false;
		try {
			const clients = deviceClients(liveTransport);
			const identifier = asMensaLoginEmail(rawEmail);
			const login = await clients.compass.account.loginBasic(identifier, password);
			const token = login.token?.trim();
			if (!token || login.needsOtp) {
				this.mensaStatus = 'idle';
				this.mensaBadCredentials = true;
				return false;
			}
			await clients.compass.account.getUserProfile(new CompassBearerAuthAuth(token));
			const temporary = consumePendingPasswordReset(identifier);
			this.compassToken = token;
			this.mensaStatus = 'connected';
			this.mensaPassword = '';
			if (temporary && this.step === 'mensa') {
				// Signed in with the emailed temporary password: offer to replace it in-sheet.
				this.#mensaSignedInPassword = password;
				this.mensaTemporaryPassword = true;
				this.mensaPasswordChangeFailed = false;
				this.mensaModalOpen = true;
			} else {
				this.#mensaSignedInPassword = '';
				this.mensaTemporaryPassword = false;
				this.mensaModalOpen = false;
				if (this.step === 'mensa') this.next();
			}
			return true;
		} catch (err) {
			this.mensaStatus = 'idle';
			if (err instanceof CompassError && (err.status === 401 || err.status === 403)) {
				this.mensaBadCredentials = true;
			} else {
				this.mensaError = err instanceof Error ? err.message : 'Sign-in failed.';
			}
			return false;
		}
	}

	/** Replaces the emailed temporary password with `newPassword`, then advances from Mensa. */
	async changeMensaPassword(newPassword: string): Promise<boolean> {
		if (
			!this.mensaTemporaryPassword ||
			this.mensaPasswordChanging ||
			!newPassword ||
			!this.compassToken
		) {
			return false;
		}
		const temporary = this.#mensaSignedInPassword;
		this.mensaPasswordChanging = true;
		this.mensaPasswordChangeFailed = false;
		try {
			const clients = deviceClients(liveTransport);
			await clients.compass.account.updatePassword(
				temporary,
				newPassword,
				newPassword,
				new CompassBearerAuthAuth(this.compassToken)
			);
			this.#mensaSignedInPassword = '';
			this.mensaPasswordChanging = false;
			this.mensaTemporaryPassword = false;
			this.mensaModalOpen = false;
			if (this.step === 'mensa') this.next();
			return true;
		} catch {
			this.mensaPasswordChanging = false;
			this.mensaPasswordChangeFailed = true;
			return false;
		}
	}

	/** Keeps the temporary password for now and leaves the Mensa step. */
	keepTemporaryMensaPassword(): void {
		if (!this.mensaTemporaryPassword) return;
		this.#mensaSignedInPassword = '';
		this.mensaTemporaryPassword = false;
		this.mensaPasswordChangeFailed = false;
		this.mensaModalOpen = false;
		if (this.step === 'mensa') this.next();
	}

	skipMensa(): void {
		this.mensaStatus = 'skipped';
		this.mensaModalOpen = false;
		if (this.step === 'mensa') this.next();
	}

	/** The CoffeecApp client before the account exists, for the sign-in. */
	async coffeecAppApi(): Promise<CoffeecAppApi> {
		return deviceClients(await deviceTransport()).coffeecApp;
	}

	/** Signs in to CoffeecApp; the session waits to be saved with the account. */
	async submitCoffeecApp(): Promise<boolean> {
		const phone = normalizePhone(this.coffeecAppPhone, this.coffeecAppRegion);
		const password = this.coffeecAppPassword;
		this.coffeecAppPhoneInvalid = !phone;
		if (!phone || !password || this.coffeecAppStatus === 'loading') return false;

		this.coffeecAppStatus = 'loading';
		this.coffeecAppBadCredentials = false;
		this.coffeecAppError = null;
		try {
			this.#acceptCoffeecApp(
				await requestCoffeecAppTokens(await this.coffeecAppApi(), phone, password)
			);
			return true;
		} catch (err) {
			this.coffeecAppStatus = 'idle';
			const kind = toDataError(err).kind;
			if (kind === 'auth' || kind === 'rejected' || kind === 'forbidden') {
				this.coffeecAppBadCredentials = true;
			} else {
				this.coffeecAppError = err instanceof Error ? err.message : 'Sign-in failed.';
			}
			return false;
		}
	}

	#acceptCoffeecApp(tokens: CoffeecAppTokens): void {
		this.coffeecAppTokens = tokens;
		this.coffeecAppStatus = 'connected';
		this.coffeecAppPassword = '';
		this.coffeecAppError = null;
		this.coffeecAppModalOpen = false;
		if (this.step === 'coffeecapp') this.next();
	}

	skipCoffeecApp(): void {
		this.coffeecAppStatus = 'skipped';
		this.coffeecAppModalOpen = false;
		if (this.step === 'coffeecapp') this.next();
	}

	skipProtection(): void {
		this.protectionEnabled = false;
		this.protectionPin = '';
		this.protectionStage = 'ask_lock';
		if (this.step === 'protection') this.next();
	}

	askPin(): void {
		this.pinRun++;
		this.pinModalOpen = true;
	}

	confirmPin(pin: string): void {
		this.protectionPin = pin;
		this.protectionEnabled = true;
		this.pinModalOpen = false;
		this.protectionStage = 'ask_timeout';
	}

	finishProtectionTimeout(): void {
		if (this.step === 'protection') this.next();
	}

	/**
	 * Shows the calendar group of each career picked and hides the others' (never deleted: the
	 * student can show them again), then adds the friends' shared calendars.
	 */
	async #setUpCalendar(accountId: string): Promise<void> {
		const store = externalCalendarsStore(accountId);
		await store.load();
		const feeds = (careers: readonly Career[]) =>
			careers.flatMap((career) =>
				(['lesson', 'exam', 'deadline'] as const).map((source) =>
					entryId(careerCalendarId(career.id), source)
				)
			);
		const groups = (careers: readonly Career[]) =>
			careers.map((career) => careerCalendarId(career.id));
		/* A closed career starts hidden and an open one shown: only the other way round is stored. */
		const shown = this.pickedCareers.filter((career) => !isOpenCareer(career));
		const hidden = this.careers.filter(
			(career) => isOpenCareer(career) && !this.#picked.has(career.id)
		);
		if (shown.length > 0) {
			await store.updateViews(feeds(shown), { visible: true });
			await store.updateViews(groups(shown), { collapsed: false });
		}
		if (hidden.length > 0) {
			await store.updateViews(feeds(hidden), { visible: false });
			await store.updateViews(groups(hidden), { collapsed: true });
		}
		for (const staged of this.sharedCalendars) {
			await store.createCalendar('imported', staged.calendar, {
				programName: staged.programName,
				colorKey: staged.colorKey
			});
		}
	}

	async commit(): Promise<{ ok: boolean }> {
		if (!this.verifiedEsse3) {
			this.jumpTo('esse3');
			return { ok: false };
		}
		if (!this.verifiedElearning) {
			this.jumpTo('elearning');
			return { ok: false };
		}
		if (this.committing) return { ok: false };

		this.committing = true;
		this.commitError = null;
		try {
			const committed = await session.completeOnboarding({
				esse3: this.verifiedEsse3,
				elearning: this.verifiedElearning,
				accountId: this.#accountId,
				affluences: this.affluencesLinked,
				compassToken: this.compassToken,
				coffeecApp: this.coffeecAppTokens
			});
			this.#committed = true;
			/* A second tab waiting on this setup (`takenState`) may now open the app with the account. */
			void settleTaken(true);
			this.moodle.finished();
			/* Courses that never loaded leave nothing saved: the calendar starts from the defaults. */
			await Promise.all(
				this.pickedCareers.map(async (career) => {
					const courses = this.coursesOf(career.id);
					if (!courses.ready) return;
					await selectionStore({ account: committed.account, career }).save(courses.selection);
				})
			);
			/* The calendar works without them: a failure here doesn't hold the account back. */
			await this.#setUpCalendar(committed.account.id).catch(() => undefined);

			if (
				this.mode === 'first_launch' &&
				this.protectionEnabled &&
				this.protectionPin &&
				!appLock.enabled
			) {
				await appLock.enable(this.protectionPin, this.protectionTimeout);
			}
			this.protectionPin = '';
			return { ok: true };
		} catch (err) {
			this.commitError = silent(err)
				? m.common_error_storage_not_answering()
				: err instanceof Error
					? err.message
					: 'Unable to complete setup.';
			return { ok: false };
		} finally {
			this.committing = false;
		}
	}
}
