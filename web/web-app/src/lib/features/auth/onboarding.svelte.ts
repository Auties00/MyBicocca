import { CompassBearerAuthAuth, CompassError } from '@mybicocca/data-api/compass';
import { AffluencesError } from '@mybicocca/data-api/affluences';
import {
	isMoodleProtocolHandlerConfirmed,
	openLocalMoodleLoginPopup,
	openRemoteMoodleLoginPopup,
	registerMoodleProtocolHandler,
	supportsLocalMoodleProtocolHandler,
	type MoodleTokens
} from '#lib/api/auth/moodleAuth.ts';
import { deviceClients } from '#lib/api/clients.ts';
import { liveTransport } from '#lib/api/transport.ts';
import { normalizeUsername } from '#lib/data/account.ts';
import {
	session,
	type VerifiedElearningSession,
	type VerifiedEsse3Session
} from '#lib/data/session.svelte.ts';
import type { SignInFailure } from '#lib/data/signIn.ts';
import { libraryLinks } from '#lib/features/library/account.svelte.ts';
import { asMensaLoginEmail } from '#lib/features/mensa/model.ts';
import { appLock, type LockTimeout } from '#lib/features/settings/lock/appLock.svelte.ts';

export type OnboardingMode = 'first_launch' | 'add_account';

export type OnboardingStep =
	| 'welcome'
	| 'theme'
	| 'esse3'
	| 'elearning'
	| 'affluences'
	| 'mensa'
	| 'protection'
	| 'complete'
	| 'optional_services';

export type ServiceStepStatus = 'idle' | 'loading' | 'awaiting_action' | 'connected' | 'skipped';

export type ProtectionStage = 'ask_lock' | 'ask_timeout';

export const FIRST_LAUNCH_STEPS: readonly OnboardingStep[] = [
	'welcome',
	'theme',
	'esse3',
	'elearning',
	'affluences',
	'mensa',
	'protection',
	'complete'
];

export const ADD_ACCOUNT_STEPS: readonly OnboardingStep[] = [
	'esse3',
	'elearning',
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

	// E-Learning staged state
	elearningStatus = $state<ServiceStepStatus>('idle');
	elearningError = $state<string | null>(null);
	verifiedElearning = $state.raw<VerifiedElearningSession | null>(null);

	// Affluences staged state
	affluencesStatus = $state<ServiceStepStatus>('idle');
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
	compassToken = $state<string | null>(null);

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

	readonly effectiveMensaEmail: string = $derived(this.mensaEmail.trim() || this.normalizedEmail);

	readonly canGoBack: boolean = $derived(
		this.stepIndex > 0 || (this.step === 'protection' && this.protectionStage === 'ask_timeout')
	);

	readonly hasInFlightWork: boolean = $derived(
		this.esse3Status === 'loading' ||
			this.elearningStatus === 'loading' ||
			this.affluencesStatus === 'loading' ||
			this.mensaStatus === 'loading' ||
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

	next(): void {
		if (this.stepIndex < this.steps.length - 1) {
			this.direction = 1;
			this.stepIndex += 1;
		}
	}

	back(): void {
		if (this.hasInFlightWork) return;
		if (this.step === 'protection' && this.protectionStage === 'ask_timeout') {
			this.protectionStage = 'ask_lock';
			return;
		}
		if (this.stepIndex > 0) {
			this.direction = -1;
			this.stepIndex -= 1;
		}
	}

	jumpTo(target: OnboardingStep): void {
		const idx = this.steps.indexOf(target);
		if (idx === -1) return;
		this.direction = idx >= this.stepIndex ? 1 : -1;
		this.stepIndex = idx;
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
			this.verifiedElearning = null;
			this.elearningStatus = 'idle';
			this.elearningError = null;
			this.affluencesLinked = null;
			this.affluencesUuid = null;
			this.affluencesStatus = 'idle';
		}

		this.verifiedEsse3 = result.session;
		this.esse3Status = 'connected';
		this.esse3Password = '';
		this.esse3ModalOpen = false;
		if (this.step === 'esse3') this.next();
		return true;
	}

	/**
	 * Opens E-Learning authentication from a user click:
	 * - On browsers supporting `web+` protocol handlers, registers `web+mybicocca` synchronously on
	 *   the click gesture (and launches the local login popup immediately if already confirmed).
	 * - Otherwise (Safari / iOS / Android), launches `/login/moodle-remote` synchronously in a
	 *   separate tab/popup inside the same click gesture.
	 */
	openMoodleAuth(): void {
		this.elearningError = null;
		this.moodlePopup = null;
		if (supportsLocalMoodleProtocolHandler()) {
			registerMoodleProtocolHandler();
			if (isMoodleProtocolHandlerConfirmed()) {
				this.moodlePopup = openLocalMoodleLoginPopup();
			}
		} else {
			this.moodlePopup = openRemoteMoodleLoginPopup();
		}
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

	async sendAffluencesLink(): Promise<boolean> {
		const email = this.normalizedEmail;
		if (!email || this.affluencesStatus === 'loading') return false;
		this.affluencesStatus = 'loading';
		this.affluencesError = null;
		this.affluencesNotOpened = false;
		try {
			const clients = deviceClients(liveTransport);
			const deviceAuth = await libraryLinks.deviceAuth(clients.affluences);
			const res = await clients.affluences.account.requestEmailValidation({ email }, deviceAuth);
			this.affluencesUuid = res.requestUuid;
			this.affluencesStatus = 'awaiting_action';
			return true;
		} catch (err) {
			this.affluencesStatus = this.affluencesUuid ? 'awaiting_action' : 'idle';
			this.affluencesError = err instanceof Error ? err.message : 'Unable to send link.';
			return false;
		}
	}

	async verifyAffluencesLink(silent = false): Promise<boolean> {
		const email = this.normalizedEmail;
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
			this.compassToken = token;
			this.mensaPassword = '';
			this.mensaStatus = 'connected';
			this.mensaModalOpen = false;
			if (this.step === 'mensa') this.next();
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
				affluences: this.affluencesLinked,
				compassToken: this.compassToken
			});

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
