import { CompassBearerAuthAuth, CompassError } from '@mybicocca/data-api/compass';
import { AffluencesError } from '@mybicocca/data-api/affluences';
import { openRemoteMoodleLoginPopup, type MoodleTokens } from '#lib/api/auth/moodleAuth.ts';
import { deviceClients } from '#lib/api/clients.ts';
import { liveTransport } from '#lib/api/transport.ts';
import { isOpen, normalizeUsername, preselectedCareerId, type Career } from '#lib/data/account.ts';
import { accountPrefix } from '#lib/data/keys.ts';
import { cache } from '#lib/data/query.svelte.ts';
import {
	session,
	type SessionScope,
	type VerifiedElearningSession,
	type VerifiedEsse3Session
} from '#lib/data/session.svelte.ts';
import type { SignInFailure } from '#lib/data/signIn.ts';
import {
	CourseSelectionController,
	ElearningCoursesController
} from '#lib/features/courseSelection/controller.svelte.ts';
import { selectionStore } from '#lib/features/courseSelection/store.svelte.ts';
import { libraryLinks } from '#lib/features/library/account.svelte.ts';
import { asMensaLoginEmail } from '#lib/features/mensa/model.ts';
import { consumePendingPasswordReset } from '#lib/features/mensa/passwordReset.ts';
import { appLock, type LockTimeout } from '#lib/features/settings/lock/appLock.svelte.ts';

export type OnboardingMode = 'first_launch' | 'add_account';

export type OnboardingStep =
	| 'welcome'
	| 'theme'
	| 'esse3'
	| 'career'
	| 'courses'
	| 'elearning'
	| 'elearning_courses'
	| 'affluences'
	| 'mensa'
	| 'protection'
	| 'complete'
	| 'optional_services';

export type ServiceStepStatus = 'idle' | 'loading' | 'awaiting_action' | 'connected' | 'skipped';

export type AffluencesBookings = 'unchecked' | 'checking' | 'link_sent' | 'none' | 'unknown';

export type ProtectionStage = 'ask_lock' | 'ask_timeout';

export const AFFLUENCES_CHECK_TIMEOUT_MS = 8_000;

export const FIRST_LAUNCH_STEPS: readonly OnboardingStep[] = [
	'welcome',
	'theme',
	'esse3',
	'career',
	'courses',
	'elearning',
	'elearning_courses',
	'mensa',
	'affluences',
	'protection',
	'complete'
];

export const ADD_ACCOUNT_STEPS: readonly OnboardingStep[] = [
	'esse3',
	'career',
	'courses',
	'elearning',
	'elearning_courses',
	'optional_services'
];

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

export class OnboardingController {
	readonly mode: OnboardingMode;
	readonly steps: readonly OnboardingStep[];
	readonly trackedSteps: readonly OnboardingStep[];

	stepIndex = $state(0);
	direction = $state<1 | -1>(1);

	// ESSE3 staged state
	esse3Email = $state('');
	esse3Password = $state('');
	esse3Remember = $state(true);
	esse3EmailInvalid = $state(false);
	esse3Status = $state<ServiceStepStatus>('idle');
	esse3Failure = $state<SignInFailure | null>(null);
	verifiedEsse3 = $state.raw<VerifiedEsse3Session | null>(null);

	// Career and courses staged state
	/** The career picked for the account; preselected once Esse3 is connected. */
	careerId = $state<number | null>(null);
	readonly courses = new CourseSelectionController();
	readonly spaces = new ElearningCoursesController();
	/** The id the account is staged under and committed with, so its cached reads carry over. */
	#accountId = crypto.randomUUID();
	#scope: { careerId: number; scope: Promise<SessionScope | undefined> } | undefined;
	#committed = false;

	// E-Learning staged state
	elearningStatus = $state<ServiceStepStatus>('idle');
	elearningError = $state<string | null>(null);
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
	/** Popup launched synchronously on user click when local protocol login is already confirmed. */
	moodlePopup: Window | null = null;
	affluencesModalOpen = $state(false);
	mensaModalOpen = $state(false);
	mensaSignUpOpen = $state(false);
	pinModalOpen = $state(false);

	constructor(mode: OnboardingMode) {
		this.mode = mode;
		this.steps = mode === 'first_launch' ? FIRST_LAUNCH_STEPS : ADD_ACCOUNT_STEPS;
		this.trackedSteps = mode === 'first_launch' ? this.steps.slice(1) : this.steps;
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

	/** The verified account's careers, the open ones first, as the career picker lists them. */
	readonly careers: Career[] = $derived(
		[...(this.verifiedEsse3?.careers ?? [])].sort(
			(a, b) =>
				Number(isOpen(b.status)) - Number(isOpen(a.status)) || b.academicYear - a.academicYear
		)
	);

	readonly effectiveAffluencesEmail: string = $derived(
		this.affluencesEmail.trim() || this.normalizedEmail
	);

	readonly effectiveMensaEmail: string = $derived(this.mensaEmail.trim() || this.normalizedEmail);

	readonly canGoBack: boolean = $derived(
		this.stepIndex > 0 || (this.step === 'protection' && this.protectionStage === 'ask_timeout')
	);

	readonly hasInFlightWork: boolean = $derived(
		this.esse3Status === 'loading' ||
			this.elearningStatus === 'loading' ||
			this.affluencesStatus === 'loading' ||
			this.mensaStatus === 'loading' ||
			this.mensaPasswordChanging ||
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
		return 1;
	}

	/**
	 * Whether a step is part of this run: the e-learning courses only once e-learning is connected
	 * and some course is selected to look up.
	 */
	#shows(step: OnboardingStep): boolean {
		if (step !== 'elearning_courses') return true;
		return this.elearningStatus === 'connected' && this.courses.selection.length > 0;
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

	back(): void {
		if (this.hasInFlightWork) return;
		if (this.step === 'protection' && this.protectionStage === 'ask_timeout') {
			this.protectionStage = 'ask_lock';
			return;
		}
		let index = this.stepIndex - 1;
		while (index > 0 && !this.#shows(this.steps[index])) index -= 1;
		if (index >= 0) {
			this.direction = -1;
			this.stepIndex = index;
		}
	}

	jumpTo(target: OnboardingStep): void {
		const idx = this.steps.indexOf(target);
		if (idx === -1) return;
		this.direction = idx >= this.stepIndex ? 1 : -1;
		this.stepIndex = idx;
		this.#entered();
	}

	#entered(): void {
		if (this.step === 'courses') void this.loadCourses();
		else if (this.step === 'elearning_courses') void this.loadSpaces();
	}

	/** The staged account as a scope for the picked career, its clients built once per career. */
	#stagedScope(): Promise<SessionScope | undefined> {
		const esse3 = this.verifiedEsse3;
		const careerId = this.careerId;
		if (esse3 === null || careerId === null) return Promise.resolve(undefined);
		if (this.#scope?.careerId !== careerId) {
			this.#scope = {
				careerId,
				scope: session
					.stagedScope(this.#accountId, careerId, esse3, () => this.verifiedElearning)
					.catch(() => undefined)
			};
		}
		return this.#scope.scope;
	}

	/** Loads the picked career's courses; again after a failure, or for another career. */
	async loadCourses(): Promise<void> {
		const scope = await this.#stagedScope();
		if (scope !== undefined) await this.courses.load(scope);
	}

	async loadSpaces(): Promise<void> {
		const scope = await this.#stagedScope();
		if (scope !== undefined) await this.spaces.load(scope, this.courses.selection);
	}

	/** Picks a career, whose courses start loading at once, as the preselected one's did. */
	selectCareer(careerId: number): void {
		if (careerId === this.careerId) return;
		this.careerId = careerId;
		void this.loadCourses();
	}

	confirmCareer(): void {
		if (this.careerId === null) return;
		if (this.step === 'career') this.next();
	}

	/** Forgets what a sign-in never committed left in the cache. */
	dispose(): void {
		if (!this.#committed) void cache.remove(accountPrefix(this.#accountId));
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
			allowDuplicate: false
		});

		if (!result.ok) {
			this.esse3Status = 'idle';
			this.esse3Failure = result.reason;
			return false;
		}

		// Clear downstream sessions if the student went back and signed in with a different identity.
		if (previousUsername && previousUsername !== result.session.username) {
			void cache.remove(accountPrefix(this.#accountId));
			this.#accountId = crypto.randomUUID();
			this.#scope = undefined;
			this.careerId = null;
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

		this.verifiedEsse3 = result.session;
		this.esse3Status = 'connected';
		this.esse3Password = '';
		this.esse3ModalOpen = false;
		if (!result.session.careers.some((career) => career.id === this.careerId)) {
			this.careerId = preselectedCareerId(result.session.careers);
		}
		/* The preselected career's courses load while the student confirms it: Esse3 takes seconds. */
		void this.loadCourses();
		if (this.step === 'esse3') this.next();
		return true;
	}

	/**
	 * Opens E-Learning authentication from a user click by launching `/login/moodle-remote`
	 * synchronously in a new browser tab inside the same click gesture.
	 */
	openMoodleAuth(): void {
		this.elearningError = null;
		this.moodlePopup = openRemoteMoodleLoginPopup();
		this.moodleModalOpen = true;
	}

	async completeElearning(tokens: MoodleTokens): Promise<boolean> {
		this.moodlePopup = null;
		this.elearningStatus = 'loading';
		this.elearningError = null;
		const result = await session.verifyElearning(tokens);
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

	/**
	 * Asks Affluences for the sign-in link as the Library step opens, once per address. Most
	 * students have never booked, so the step learns up front whether there is anything to link,
	 * and those who have booked find the link already in their inbox.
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
			if (this.affluencesStatus === 'idle') {
				this.affluencesStatus = 'awaiting_action';
			}
		} catch (err) {
			if (err instanceof AffluencesError && err.code === AffluencesError.NotFound) {
				this.affluencesBookings = 'none';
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

	skipProtection(): void {
		this.protectionEnabled = false;
		this.protectionPin = '';
		this.protectionStage = 'ask_lock';
		if (this.step === 'protection') this.next();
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

	async commit(): Promise<{ ok: true; needsCareerPick: boolean } | { ok: false }> {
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
				remember: this.esse3Remember,
				accountId: this.#accountId,
				...(this.careerId === null ? {} : { careerId: this.careerId }),
				affluences: this.affluencesLinked,
				compassToken: this.compassToken
			});
			this.#committed = true;
			/* Courses that never loaded leave nothing saved: the calendar starts from the defaults. */
			if (this.courses.ready) {
				await selectionStore({
					account: committed.account,
					career: { id: committed.account.selectedCareerId }
				}).save(this.courses.selection);
			}

			if (this.mode === 'first_launch' && this.protectionEnabled && this.protectionPin) {
				await appLock.enable(this.protectionPin, this.protectionTimeout);
			}
			this.protectionPin = '';
			return { ok: true, needsCareerPick: committed.needsCareerPick };
		} catch (err) {
			this.commitError = err instanceof Error ? err.message : 'Unable to complete setup.';
			return { ok: false };
		} finally {
			this.committing = false;
		}
	}
}
