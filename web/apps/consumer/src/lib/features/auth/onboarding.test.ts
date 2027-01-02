import { afterEach, describe, expect, it, vi } from 'vitest';
import { AffluencesAccountApi, AffluencesError } from '@mybicocca/data-api/affluences';
import { ApiFailure } from '@mybicocca/data-api/runtime';
import type { Account, Career } from '#lib/data/account.ts';
import { session, type VerifiedEsse3Session } from '#lib/data/session.svelte.ts';
import { v4 as randomUUID } from 'uuid';
import { idbEntries, idbGet, StorageNotAnswering } from '#lib/data/idb.ts';
import { accountStore } from '#lib/data/accountStore.ts';
import { withLock } from '#lib/data/locks.ts';
import { ACCOUNTS_LOCK } from '#lib/data/orphans.ts';
import { cache } from '#lib/data/query.svelte.ts';
import { vault } from '#lib/data/vault.ts';
import { m } from '#lib/paraglide/messages.js';
import { memoryLocks } from '#lib/testing/memoryStorage.ts';
import {
	handoffOpen,
	leaveFailure,
	leaveTokens,
	openHandoff,
	settleTaken,
	takenState,
	takeTokens,
	waitForTaken
} from './moodleHandoffStore.ts';
import { appLock } from '#lib/features/settings/lock/appLock.svelte.ts';
import { stepHref } from './stepHref.ts';
import {
	ADD_ACCOUNT_STEPS,
	FIRST_LAUNCH_STEPS,
	OnboardingController,
	isValidUniversityEmail
} from './onboarding.svelte.ts';
import type { Departure } from './signInDocument.ts';

const career = (
	id: number,
	status: Career['status'],
	academicYear: number,
	level: Career['level']
): Career => ({
	id,
	enrollmentTraitId: id * 10,
	programId: id * 100,
	easyStaffProgramCode: `E${id}`,
	academicYearEnrollmentId: academicYear * 10 + id,
	studentNumber: '869123',
	description: 'INFORMATICA',
	academicYear,
	status,
	level
});

/* Node has no IndexedDB: the app's stores run in memory, which here stands for the browser's. */
/** Settles as the press a test holds is over. */
const press = vi.hoisted(() => ({ over: Promise.resolve() }));
vi.mock('#lib/ui/steady.svelte.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/ui/steady.svelte.ts')>()),
	pressOver: () => press.over
}));
vi.mock('#lib/data/idb.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/data/idb.ts')>()),
	idbVolatile: async () => false
}));

const bachelor = career(1, 'active', 2023, 'bachelor');
const master = career(2, 'provisional', 2026, 'master');
const ended = career(3, 'other', 2020, 'bachelor');

const signedIn = (careers: Career[]) =>
	({ username: 'm.rossi@campus.unimib.it', careers }) as unknown as VerifiedEsse3Session;

describe('isValidUniversityEmail', () => {
	it('accepts bare university usernames and valid email addresses', () => {
		expect(isValidUniversityEmail('m.rossi')).toBe(true);
		expect(isValidUniversityEmail('m.rossi@campus.unimib.it')).toBe(true);
		expect(isValidUniversityEmail('prof.name@unimib.it')).toBe(true);
	});

	it('rejects blanks, whitespace, and malformed domains', () => {
		expect(isValidUniversityEmail('')).toBe(false);
		expect(isValidUniversityEmail('   ')).toBe(false);
		expect(isValidUniversityEmail('m.rossi @campus.unimib.it')).toBe(false);
		expect(isValidUniversityEmail('m.rossi@localhost')).toBe(false);
		expect(isValidUniversityEmail('@campus.unimib.it')).toBe(false);
		expect(isValidUniversityEmail('m.rossi@campus.')).toBe(false);
	});
});

describe('OnboardingController', () => {
	it('follows the FirstLaunch step order and tracks progress excluding Welcome', () => {
		const flow = new OnboardingController('first_launch');
		expect(flow.steps).toEqual(FIRST_LAUNCH_STEPS);
		expect(flow.step).toBe('welcome');
		expect(flow.trackedIndex).toBe(-1);
		expect(flow.canGoBack).toBe(false);

		flow.next();
		expect(flow.step).toBe('language');
		expect(flow.trackedIndex).toBe(0);
		expect(flow.canGoBack).toBe(true);
		expect(flow.segmentFill(0)).toBe(1);
		expect(flow.segmentFill(1)).toBe(0);
	});

	it('uses the streamlined sequence for AddAccount', () => {
		const flow = new OnboardingController('add_account');
		expect(flow.steps).toEqual(ADD_ACCOUNT_STEPS);
		expect(flow.step).toBe('esse3');
		expect(flow.trackedSteps).toEqual([
			'esse3',
			'career',
			'courses',
			'elearning',
			'elearning_courses',
			'friends',
			'optional_services'
		]);
		expect(flow.trackedIndex).toBe(0);
	});

	it('puts the career and the courses after Esse3, the e-learning courses after e-learning', () => {
		expect(FIRST_LAUNCH_STEPS).toEqual([
			'welcome',
			'language',
			'theme',
			'esse3',
			'career',
			'courses',
			'elearning',
			'elearning_courses',
			'friends',
			'optional_services',
			'protection',
			'complete'
		]);
		for (const steps of [FIRST_LAUNCH_STEPS, ADD_ACCOUNT_STEPS]) {
			const after = (step: (typeof steps)[number]) => steps[steps.indexOf(step) + 1];
			expect(after('esse3')).toBe('career');
			expect(after('career')).toBe('courses');
			expect(after('courses')).toBe('elearning');
			expect(after('elearning')).toBe('elearning_courses');
			expect(after('elearning_courses')).toBe('friends');
		}
	});

	it('picks the open careers and leaves the closed ones out, in list order', () => {
		const flow = new OnboardingController('add_account');
		flow.useEsse3(signedIn([master, bachelor, ended]));
		expect(flow.careers.map(({ id }) => id)).toEqual([2, 1, 3]);
		expect(flow.pickedCareers.map(({ id }) => id)).toEqual([2, 1]);
		expect(flow.coursesCareerId).toBe(2);
		expect(flow.isPicked(3)).toBe(false);
	});

	it('picks the newest career when none is open', () => {
		const flow = new OnboardingController('add_account');
		flow.useEsse3(signedIn([ended, { ...ended, id: 4, academicYear: 2021 }]));
		expect(flow.pickedCareers.map(({ id }) => id)).toEqual([4]);
	});

	it('waits for a career before leaving the careers step', () => {
		const flow = new OnboardingController('add_account');
		vi.spyOn(flow, 'loadCourses').mockResolvedValue();
		flow.useEsse3(signedIn([bachelor, ended]));
		flow.jumpTo('career');
		flow.pickCareer(1, false);
		expect(flow.coursesCareerId).toBeNull();
		flow.confirmCareers();
		expect(flow.step).toBe('career');

		flow.pickCareer(3, true);
		expect(flow.coursesCareerId).toBe(3);
		flow.confirmCareers();
		expect(flow.step).toBe('courses');
		flow.back();
		expect(flow.step).toBe('career');
	});

	it('skips the careers step when there is one career', () => {
		const flow = new OnboardingController('add_account');
		flow.useEsse3(signedIn([bachelor]));
		flow.next();
		expect(flow.step).toBe('courses');
		flow.back();
		expect(flow.step).toBe('esse3');
	});

	it("starts loading a career's courses as soon as it is picked", () => {
		const flow = new OnboardingController('add_account');
		const load = vi.spyOn(flow, 'loadCourses').mockResolvedValue();
		flow.useEsse3(signedIn([bachelor, ended]));
		flow.pickCareer(1, true);
		expect(load).not.toHaveBeenCalled();
		flow.pickCareer(3, true);
		expect(load).toHaveBeenCalledTimes(1);
		flow.pickCareer(3, false);
		expect(load).toHaveBeenCalledTimes(1);
	});

	it('shows only the courses of a picked career', () => {
		const flow = new OnboardingController('add_account');
		vi.spyOn(flow, 'loadCourses').mockResolvedValue();
		flow.useEsse3(signedIn([master, bachelor, ended]));
		flow.showCourses(3);
		expect(flow.coursesCareerId).toBe(2);
		expect(flow.coursesOf(1)).not.toBe(flow.coursesOf(2));
		expect(flow.courses).toBe(flow.coursesOf(2));
	});

	it('skips the e-learning courses when e-learning is not connected, both ways', () => {
		const flow = new OnboardingController('first_launch');
		flow.jumpTo('elearning');
		flow.next();
		expect(flow.step).toBe('friends');
		flow.back();
		expect(flow.step).toBe('elearning');
	});

	it('skips the e-learning courses when no course is selected to look up', () => {
		const flow = new OnboardingController('add_account');
		flow.elearningStatus = 'connected';
		flow.jumpTo('elearning');
		expect(flow.courses.selection).toEqual([]);
		flow.next();
		expect(flow.step).toBe('friends');
		flow.back();
		expect(flow.step).toBe('elearning');
	});

	it('picks the palette, then the brightness, as two pages of the theme step', () => {
		const flow = new OnboardingController('first_launch');
		flow.jumpTo('theme');
		const themeIdx = flow.trackedIndex;
		expect(flow.themeStage).toBe('palette');
		expect(flow.segmentFill(themeIdx)).toBe(0.5);

		flow.continueTheme();
		expect(flow.step).toBe('theme');
		expect(flow.themeStage).toBe('brightness');
		expect(flow.segmentFill(themeIdx)).toBe(1);

		// Back on the brightness page returns to the palette instead of leaving the step.
		flow.back();
		expect(flow.step).toBe('theme');
		expect(flow.themeStage).toBe('palette');

		flow.continueTheme();
		flow.continueTheme();
		expect(flow.step).toBe('esse3');

		// Coming back into the step lands on its last page.
		flow.back();
		expect(flow.step).toBe('theme');
		expect(flow.themeStage).toBe('brightness');
	});

	it('offers no PIN where one is in place: it may guard an account this start could not read', () => {
		const enabled = vi.spyOn(appLock, 'enabled', 'get').mockReturnValue(true);
		try {
			const flow = new OnboardingController('first_launch');
			flow.jumpTo('optional_services');
			flow.next();
			expect(flow.step).toBe('complete');
		} finally {
			enabled.mockRestore();
		}
	});

	it('sets no PIN of its own over one in place when the account is made', async () => {
		const enabled = vi.spyOn(appLock, 'enabled', 'get').mockReturnValue(true);
		const enable = vi.spyOn(appLock, 'enable').mockResolvedValue();
		const completed = vi
			.spyOn(session, 'completeOnboarding')
			.mockResolvedValue({ account: { id: 'b' } as Account });
		try {
			const flow = new OnboardingController('first_launch');
			flow.useEsse3({
				username: 'b',
				password: 'x',
				user: { userId: 'b', firstName: 'B', lastName: 'B', personId: 2, fiscalCode: '' },
				careers: [],
				esse3Jwt: { jwt: 'j', expiresAt: 0 }
			} as unknown as VerifiedEsse3Session);
			flow.verifiedElearning = { wsToken: 'w', privateToken: 'p', learning: null } as never;
			flow.confirmPin('1111');
			expect((await flow.commit()).ok).toBe(true);
			expect(enable).not.toHaveBeenCalled();
		} finally {
			enabled.mockRestore();
			enable.mockRestore();
			completed.mockRestore();
		}
	});

	it('says in the app’s words that the setup was not saved, not in the code’s', async () => {
		const completed = vi.spyOn(session, 'completeOnboarding');
		try {
			const flow = new OnboardingController('first_launch');
			flow.verifiedEsse3 = signedIn([bachelor]);
			flow.verifiedElearning = { wsToken: 'w', privateToken: 'p', learning: null } as never;
			completed.mockRejectedValueOnce(new Error('The quota has been exceeded.'));
			expect(await flow.commit()).toEqual({ ok: false });
			expect(flow.commitError).toBe(m.onboarding_error_commit_title());
			for (const [mode, button] of [
				['first_launch', m.onboarding_complete_cta()],
				['add_account', m.onboarding_optional_finish_cta()]
			] as const) {
				const unsaved = new OnboardingController(mode);
				unsaved.verifiedEsse3 = signedIn([bachelor]);
				unsaved.verifiedElearning = flow.verifiedElearning;
				completed.mockRejectedValueOnce(new StorageNotAnswering());
				expect(await unsaved.commit()).toEqual({ ok: false });
				expect(unsaved.commitError).toBe(m.onboarding_error_not_saved({ button }));
			}
		} finally {
			completed.mockRestore();
		}
	});

	it('handles sub-stage navigation and fractional progress inside AccountProtection', () => {
		const flow = new OnboardingController('first_launch');
		flow.jumpTo('protection');
		const protIdx = flow.trackedIndex;
		expect(flow.protectionStage).toBe('ask_lock');
		expect(flow.segmentFill(protIdx)).toBe(0.5);

		flow.confirmPin('1234');
		expect(flow.protectionStage).toBe('ask_timeout');
		expect(flow.protectionEnabled).toBe(true);
		expect(flow.segmentFill(protIdx)).toBe(1);

		// Back inside AskTimeout returns to AskLock instead of leaving Protection.
		flow.back();
		expect(flow.step).toBe('protection');
		expect(flow.protectionStage).toBe('ask_lock');

		// Skipping advances directly to Complete.
		flow.skipProtection();
		expect(flow.step).toBe('complete');
		expect(flow.protectionEnabled).toBe(false);
	});
});

describe('the E-Learning sign-in coming back to the onboarding', () => {
	const ORIGIN = 'https://mybicocca.example';
	const tokens = { wsToken: 'ws', privateToken: 'private' };

	/** A browser tab: its address, and what `window.open` gives. */
	function tab(opened: Window | null) {
		const open = vi.fn<(url: string) => Window | null>(() => opened);
		const assign = vi.fn<(url: string) => void>();
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response())
		);
		vi.stubGlobal('window', {
			open,
			location: { origin: ORIGIN, pathname: '/login', search: '?step=elearning', assign }
		});
		return { open, assign };
	}

	/** The state and return path the sign-in was opened with. */
	function opened(url: string) {
		const query = new URL(url).searchParams;
		return {
			state: query.get('state') ?? '',
			back: query.get('return') ?? '',
			same: query.get('same')
		};
	}

	/** The states with something kept under them. */
	const keptStates = async () =>
		(await idbEntries('meta', 'handoff/')).map(([key]) => key.slice('handoff/'.length));

	function atElearning() {
		const flow = new OnboardingController('add_account');
		vi.spyOn(flow, 'loadCourses').mockResolvedValue();
		flow.useEsse3(signedIn([bachelor, ended]));
		flow.pickCareer(3, true);
		flow.showCourses(3);
		flow.jumpTo('elearning');
		return flow;
	}

	/** Opens the sign-in from an onboarding at the E-Learning step. */
	async function launched(popup: Window | null) {
		const browser = tab(popup);
		const flow = atElearning();
		const leave = vi.fn<(to: Departure) => Promise<void>>(async ({ url }) => browser.assign(url));
		flow.moodle.leaveForSignIn = leave;
		flow.openMoodleAuth();
		const sent = opened(browser.open.mock.calls[0][0]);
		/* What the click starts: this tab going to the sign-in, the failure, or the state kept. */
		await vi.waitFor(async () => {
			if (popup === null)
				expect(browser.assign.mock.calls.length + (flow.elearningError ? 1 : 0)).toBe(1);
			else if (sent.state !== '') expect(await keptStates()).toContain(sent.state);
		});
		return { browser, flow, leave, ...sent };
	}

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it('keeps nothing until the sign-in is opened, then one state for the tab', async () => {
		tab({} as Window);
		const before = await keptStates();
		const flow = atElearning();
		flow.jumpTo('courses');
		flow.jumpTo('elearning');
		expect(await keptStates()).toEqual(before);

		flow.openMoodleAuth();
		flow.jumpTo('courses');
		flow.jumpTo('elearning');
		flow.openMoodleAuth();
		await vi.waitFor(async () =>
			expect((await keptStates()).filter((state) => !before.includes(state))).toHaveLength(1)
		);
	});

	it('shows the step again once the sign-in is given up, ready for another under the same state', async () => {
		const { browser, flow, state } = await launched({} as Window);
		flow.leftMoodle();
		expect(flow.moodleModalOpen).toBe(false);
		expect(flow.moodlePopup).toBeNull();
		expect(flow.elearningError).toBeNull();
		expect(flow.step).toBe('elearning');

		flow.openMoodleAuth();
		expect(opened(browser.open.mock.calls[1][0]).state).toBe(state);
		expect(flow.moodleModalOpen).toBe(true);
	});

	it('opens the sign-in at once under the state, bound to this onboarding', async () => {
		const { browser, flow, state, back, same } = await launched({} as Window);
		expect(state).not.toBe('');
		expect(back).toBe(`/login?step=elearning&moodle_state=${state}`);
		expect(same).toBeNull();
		expect(browser.assign).not.toHaveBeenCalled();
		expect(flow.moodle.opens(state)).toBe(true);
		expect(flow.moodle.opens('another')).toBe(false);
	});

	it('goes to the sign-in in this tab when no tab opens, its entry marked with the state', async () => {
		const { browser, flow, leave, state, back } = await launched(null);
		const [url] = browser.assign.mock.calls[0];
		expect(leave).toHaveBeenCalledWith({ state, url, kept: expect.any(Promise) });
		// Shown again as it left (the back-forward cache), this page reloads rather than take the
		// tokens: the new page goes on from the address.
		expect(flow.moodle.leaving).toBe(true);
		await leaveTokens(state, tokens, Date.now());
		expect(await flow.claimMoodleTokens()).toBe(false);
		expect(await takeTokens(state, Date.now())).toEqual(tokens);
		expect(browser.assign).toHaveBeenCalledTimes(1);
		expect(opened(browser.assign.mock.calls[0][0])).toEqual({ state, back, same: '1' });
	});

	it('goes to the sign-in in this tab too where the browser opened it over this page', async () => {
		const browser = tab(null);
		const own = window as unknown as { stop: () => void };
		own.stop = vi.fn();
		browser.open.mockImplementation(() => window);
		const flow = atElearning();
		flow.openMoodleAuth();
		expect(own.stop).toHaveBeenCalledOnce();
		expect(browser.assign).not.toHaveBeenCalled();
		const { state } = opened(browser.open.mock.calls[0][0]);
		await vi.waitFor(() => expect(browser.assign).toHaveBeenCalledOnce());
		/* What it comes back for is kept by the time it leaves. */
		expect(await keptStates()).toContain(state);
		expect(opened(browser.assign.mock.calls[0][0])).toMatchObject({ state, same: '1' });
		expect(flow.moodle.leaving).toBe(true);
	});

	it('opens the sign-in without a state where nothing can be kept, or says the browser cannot', async () => {
		const handoff = await import('./moodleHandoffStore.ts');
		vi.spyOn(handoff, 'canKeepHandoffs').mockReturnValue(false);
		const { browser, flow } = await launched({} as Window);
		expect(new URL(browser.open.mock.calls[0][0]).search).toBe('');
		expect(flow.elearningError).toBeNull();

		const none = tab(null);
		const alone = atElearning();
		alone.openMoodleAuth();
		expect(none.assign).not.toHaveBeenCalled();
		expect(alone.elearningError).toBe('no_window');
		expect(alone.moodleModalOpen).toBe(true);
	});

	it('says the browser cannot when no tab opens and the state cannot be kept', async () => {
		const handoff = await import('./moodleHandoffStore.ts');
		vi.spyOn(handoff, 'openHandoff').mockResolvedValue(false);
		const { browser, flow, leave } = await launched(null);
		expect(leave).not.toHaveBeenCalled();
		expect(browser.assign).not.toHaveBeenCalled();
		expect(flow.elearningError).toBe('no_window');
		expect(flow.elearningStatus).toBe('idle');
	});

	it('goes on from the e-learning step with the tokens the sign-in sealed, once', async () => {
		const { state } = await launched(null);
		await leaveTokens(state, tokens, Date.now());

		// The page loads again, in the same tab: a new onboarding.
		const flow = new OnboardingController('add_account');
		const complete = vi.spyOn(flow, 'completeElearning').mockResolvedValue(true);
		expect(await flow.resumeMoodle(state)).toBe('restored');
		expect(flow.step).toBe('elearning');
		expect(flow.esse3Status).toBe('connected');
		expect(flow.pickedCareers.map(({ id }) => id)).toEqual([1, 3]);
		expect(flow.coursesCareerId).toBe(3);
		expect(flow.moodleModalOpen).toBe(true);
		expect(complete).toHaveBeenCalledWith(tokens);
		expect(flow.stepsBefore('elearning')).toEqual(['esse3', 'career', 'courses']);

		// Loaded again once it is over: an onboarding like any other.
		flow.dispose();
		await vi.waitFor(async () => expect(await keptStates()).not.toContain(state));
		const again = new OnboardingController('add_account');
		expect(await again.resumeMoodle(state)).toBe('none');
		expect(again.step).toBe('esse3');
		expect(again.moodleModalOpen).toBe(false);
		expect(await takeTokens(state, Date.now())).toBeUndefined();
	});

	it('gives the setup to the page replacing the one that took it, not to a duplicated tab', async () => {
		const locks = memoryLocks();
		const before = navigator.locks;
		Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
		vi.stubGlobal('sessionStorage', undefined);
		try {
			const { state } = await launched(null);
			const page = new OnboardingController('add_account');
			expect(await page.resumeMoodle(state)).toBe('restored');

			/* The same names, the page that took it still there. */
			const twin = new OnboardingController('add_account');
			expect(await twin.resumeMoodle(state)).toBe('none');
			expect(await keptStates()).toContain(state);

			/* Replaced, its locks are gone with it. */
			Object.defineProperty(navigator, 'locks', { value: memoryLocks(), configurable: true });
			const next = new OnboardingController('add_account');
			expect(await next.resumeMoodle(state)).toBe('restored');
			expect(next.pickedCareers.map(({ id }) => id)).toEqual([1, 3]);

			/* Given up, or signed in with another account: gone at once. */
			next.dispose();
			await vi.waitFor(async () => expect(await keptStates()).not.toContain(state));
		} finally {
			Object.defineProperty(navigator, 'locks', { value: before, configurable: true });
		}
	});

	it('waits for a lock given late, which is no other page holding it', async () => {
		const locks = memoryLocks();
		const before = navigator.locks;
		/* A slow phone: free, but given only after seconds, the page still starting. */
		const slow = {
			...locks,
			request: async (...asked: Parameters<typeof locks.request>) => {
				if (asked[0].includes('moodle-return')) await new Promise((r) => setTimeout(r, 3_000));
				return locks.request(...asked);
			}
		};
		Object.defineProperty(navigator, 'locks', { value: slow, configurable: true });
		vi.stubGlobal('sessionStorage', undefined);
		try {
			const { state } = await launched(null);
			const page = new OnboardingController('add_account');
			expect(await page.resumeMoodle(state)).toBe('restored');
			expect(page.step).toBe('elearning');
			page.dispose();
		} finally {
			Object.defineProperty(navigator, 'locks', { value: before, configurable: true });
		}
	}, 20_000);

	it('keeps the setup where the browser never answers for the lock, or a page frozen before it took anything has it', async () => {
		const before = navigator.locks;
		const use = (value: object) =>
			Object.defineProperty(navigator, 'locks', { value, configurable: true });
		const locks = memoryLocks();
		const never = {
			...locks,
			request: (...asked: Parameters<typeof locks.request>) =>
				asked[0].includes('moodle-return') ? new Promise(() => {}) : locks.request(...asked)
		};
		vi.stubGlobal('sessionStorage', undefined);
		try {
			const { state } = await launched(null);
			use(never);
			const mute = new OnboardingController('add_account');
			expect(await mute.resumeMoodle(state)).toBe('unanswered');
			expect(mute.elearningStatus).toBe('idle');
			expect(mute.elearningError).toBe('not_answering');
			expect(mute.moodleModalOpen).toBe(true);
			expect(mute.verifiedEsse3).toBeNull();

			const frozen = memoryLocks();
			void frozen.request(`mybicocca:moodle-return:${state}`, () => new Promise(() => {}));
			use(frozen);
			const behind = new OnboardingController('add_account');
			expect(await behind.resumeMoodle(state)).toBe('unanswered');
			mute.dispose();
			behind.dispose();

			/* Loaded again, the browser answering: all there. A duplicated tab still gets nothing. */
			use(memoryLocks());
			const again = new OnboardingController('add_account');
			expect(await again.resumeMoodle(state)).toBe('restored');
			expect(again.pickedCareers.map(({ id }) => id)).toEqual([1, 3]);
			const twin = new OnboardingController('add_account');
			expect(await twin.resumeMoodle(state)).toBe('none');
			expect(twin.verifiedEsse3).toBeNull();
			again.dispose();
		} finally {
			use(before);
		}
	}, 30_000);

	it('leaves all where storage gives no answer, for the page loaded again, until the dialog is closed', async () => {
		const names = new Map<string, string>();
		vi.stubGlobal('sessionStorage', {
			getItem: (key: string) => names.get(key) ?? null,
			setItem: (key: string, value: string) => void names.set(key, value),
			removeItem: (key: string) => void names.delete(key)
		});
		const NAMED = 'moodle-return';
		const before = navigator.locks;
		const locks = memoryLocks();
		Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		try {
			const { state } = await launched(null);
			names.set(NAMED, state);
			/* First a page that is frozen with the lock, and took nothing. */
			let thaw = () => {};
			void locks.request(
				`mybicocca:moodle-return:${state}`,
				() => new Promise<void>((resolve) => (thaw = resolve))
			);
			const behind = new OnboardingController('add_account');
			expect(await behind.resumeMoodle(state)).toBe('unanswered');
			expect(names.get(NAMED)).toBe(state);
			behind.dispose();
			thaw();
			const read = vi.spyOn(vault, 'get').mockRejectedValue(new StorageNotAnswering());
			const page = new OnboardingController('add_account');
			expect(await page.resumeMoodle(state)).toBe('unanswered');
			expect(page.elearningError).toBe('not_answering');
			expect(names.get(NAMED)).toBe(state);
			expect(locks.held.has(`mybicocca:moodle-return:${state}`)).toBe(false);
			/* None of its time is taken either: it was not given. */
			expect((await idbGet<{ returned?: boolean }>('meta', `handoff/${state}`))?.returned).toBe(
				undefined
			);

			const reload = vi.fn<() => void>();
			const open = vi.spyOn(page, 'openMoodleAuth').mockImplementation(() => {});
			page.retryMoodle(reload);
			expect(reload).toHaveBeenCalledOnce();
			expect(open).not.toHaveBeenCalled();
			expect(page.unansweredLeft()).toBe(false);
			expect(names.get(NAMED)).toBe(state);

			read.mockRestore();
			const again = new OnboardingController('add_account');
			expect(await again.resumeMoodle(state)).toBe('restored');
			again.dispose();

			/* Closed instead: the state is named no more, said once; any other failure opens a sign-in. */
			names.set(NAMED, state);
			page.moodleModalOpen = false;
			expect(page.unansweredLeft()).toBe(true);
			expect(names.has(NAMED)).toBe(false);
			expect(page.unansweredLeft()).toBe(false);
			page.elearningError = 'signin_failed';
			page.retryMoodle(reload);
			expect(open).toHaveBeenCalledOnce();
			expect(reload).toHaveBeenCalledOnce();
			page.dispose();
		} finally {
			Object.defineProperty(navigator, 'locks', { value: before, configurable: true });
		}
	}, 20_000);

	it('gives nothing to a duplicated tab while the browser never answers, whichever asks first', async () => {
		const before = navigator.locks;
		const locks = memoryLocks();
		let mute = true;
		const some = {
			...locks,
			request: (...asked: Parameters<typeof locks.request>) =>
				mute && asked[0].includes('moodle-return') ? new Promise(() => {}) : locks.request(...asked)
		};
		Object.defineProperty(navigator, 'locks', { value: some, configurable: true });
		vi.stubGlobal('sessionStorage', undefined);
		try {
			const { state } = await launched(null);
			const pair = [0, 1].map(() => new OnboardingController('add_account'));
			const first = pair.map((page) => page.resumeMoodle(state));
			expect(await Promise.all(first)).toEqual(['unanswered', 'unanswered']);
			mute = false;
			const both = [0, 1].map(() => new OnboardingController('add_account'));
			const got = await Promise.all(both.map((page) => page.resumeMoodle(state)));
			expect(got.sort()).toEqual(['none', 'restored']);
			for (const page of [...pair, ...both]) page.dispose();
		} finally {
			Object.defineProperty(navigator, 'locks', { value: before, configurable: true });
		}
	}, 30_000);

	it('names the state in the tab while the setup is kept, whichever way the page found it', async () => {
		const named = new Map<string, string>();
		vi.stubGlobal('sessionStorage', {
			getItem: (key: string) => named.get(key) ?? null,
			setItem: (key: string, value: string) => named.set(key, value),
			removeItem: (key: string) => named.delete(key)
		});
		const { state } = await launched(null);
		const flow = new OnboardingController('add_account');
		expect(await flow.resumeMoodle(state)).toBe('restored');
		expect([...named.values()]).toEqual([state]);
		flow.dispose();
		expect(named.size).toBe(0);
	});

	it('drops the setup kept at once when another student signs in', async () => {
		const { state } = await launched(null);
		const flow = new OnboardingController('add_account');
		expect(await flow.resumeMoodle(state)).toBe('restored');
		expect(await keptStates()).toContain(state);
		const other = { ...signedIn([bachelor]), username: 'l.bianchi@campus.unimib.it' };
		vi.spyOn(session, 'verifyEsse3').mockResolvedValue({ ok: true, session: other });
		flow.esse3Email = 'l.bianchi@campus.unimib.it';
		flow.esse3Password = 'password';
		await flow.submitEsse3();
		expect(flow.verifiedEsse3?.username).toBe('l.bianchi@campus.unimib.it');
		await vi.waitFor(async () => expect(await keptStates()).not.toContain(state));
	});

	it('leaves nothing of the staged account to a sweep, going to the sign-in and coming back', async () => {
		const locks = memoryLocks();
		const before = navigator.locks;
		Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
		try {
			const first = await launched(null);
			const id = first.flow.moodleProgress()?.accountId ?? '';
			const mark = `mybicocca:onboarding:${id}`;
			const marked = async () => {
				const { held, pending } = await locks.query();
				return [...held, ...pending].some(({ name }) => name === mark);
			};
			const removed = vi.spyOn(cache, 'remove');
			/* The page goes: from here the sealed progress alone names the account. */
			first.flow.dispose();
			expect(removed).not.toHaveBeenCalled();
			await vi.waitFor(async () => expect(await marked()).toBe(false));

			const flow = new OnboardingController('add_account');
			expect(await flow.resumeMoodle(first.state)).toBe('restored');
			/* Marked, and its seal still there: no moment with neither. */
			expect(await marked()).toBe(true);
			expect(await vault.get(`handoff/${first.state}/progress`)).toMatchObject({ accountId: id });
			flow.dispose();
			await vi.waitFor(() => expect(removed).toHaveBeenCalledOnce());
			await vi.waitFor(async () => expect(await marked()).toBe(false));
		} finally {
			Object.defineProperty(navigator, 'locks', { value: before, configurable: true });
		}
	});

	it('never removes the cached pages of an account committed meanwhile under the staged id', async () => {
		const first = await launched(null);
		const id = first.flow.moodleProgress()?.accountId ?? '';
		expect(id).not.toBe('');
		first.flow.dispose();
		/* Back from the sign-in, this page stages the same account again (as a second tab does)... */
		const flow = new OnboardingController('add_account');
		expect(await flow.resumeMoodle(first.state)).toBe('restored');
		/* ...while the same setup finishes elsewhere: the account is stored, its pages are its own now. */
		await accountStore.saveAccount({ id, username: 'm.rossi@campus.unimib.it' } as Account);
		const removed = vi.spyOn(cache, 'remove');
		flow.dispose();
		/* The guard reads the accounts first: given time, it still removes nothing. */
		await new Promise((done) => setTimeout(done, 100));
		expect(removed).not.toHaveBeenCalled();
	});

	it('waits for a commit under way before it reads whether the staged account is stored', async () => {
		const locks = memoryLocks();
		const before = navigator.locks;
		Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
		try {
			const first = await launched(null);
			const id = first.flow.moodleProgress()?.accountId ?? '';
			first.flow.dispose();
			const flow = new OnboardingController('add_account');
			expect(await flow.resumeMoodle(first.state)).toBe('restored');
			const order: string[] = [];
			const removed = vi
				.spyOn(cache, 'remove')
				.mockImplementation(async () => void order.push('removed'));
			/* Another tab commits the same setup, under the accounts' lock, and is not done yet. */
			let store!: () => Promise<void>;
			const committing = withLock(
				ACCOUNTS_LOCK,
				() =>
					new Promise<void>((done) => {
						store = async () => {
							await accountStore.saveAccount({
								id,
								username: 'm.rossi@campus.unimib.it'
							} as Account);
							order.push('stored');
							done();
						};
					})
			);
			await vi.waitFor(async () =>
				expect(
					(await locks.query()).held?.some(({ name }) => name === `mybicocca:${ACCOUNTS_LOCK}`)
				).toBe(true)
			);
			flow.dispose();
			await new Promise((done) => setTimeout(done, 50));
			expect(order).toEqual([]);
			await store();
			await committing;
			await new Promise((done) => setTimeout(done, 50));
			expect(order).toEqual(['stored']);
			expect(removed).not.toHaveBeenCalled();
		} finally {
			Object.defineProperty(navigator, 'locks', { value: before, configurable: true });
		}
	});

	it('says the setup ended in another tab when that tab took the tokens, and stages nothing', async () => {
		/* A tab's session storage; `from` copies another's, as window.open gives the sign-in's tab. */
		const tab = (from?: Map<string, string>) => {
			const kept = new Map(from);
			return {
				kept,
				get length() {
					return kept.size;
				},
				key: (i: number) => [...kept.keys()][i] ?? null,
				getItem: (key: string) => kept.get(key) ?? null,
				setItem: (key: string, value: string) => void kept.set(key, value),
				removeItem: (key: string) => void kept.delete(key)
			};
		};
		const first = tab();
		vi.stubGlobal('sessionStorage', first);
		/* An earlier sign-in of this tab (a first account): its own state named in its storage. */
		const earlier = await launched(null);
		await leaveTokens(earlier.state, tokens, Date.now());
		expect(await takeTokens(earlier.state, Date.now())).toEqual(tokens);
		/* The next sign-in opens its tab, which starts with a copy of this one's session storage. */
		const { state } = await launched(null);
		const second = tab(first.kept);
		await leaveTokens(state, tokens, Date.now());
		/* The tab that opened the sign-in takes them... */
		expect(await takeTokens(state, Date.now())).toEqual(tokens);
		/* ...and the sign-in's own tab, given up waiting, opens the onboarding under the same state. */
		vi.stubGlobal('sessionStorage', second);
		const other = new OnboardingController('add_account');
		const staged = vi.spyOn(other, 'moodleProgress');
		expect(await other.resumeMoodle(state)).toBe('elsewhere');
		expect(other.moodleModalOpen).toBe(false);
		expect(other.esse3Status).not.toBe('connected');
		expect(staged).not.toHaveBeenCalled();
		/* Not yet stored by the first tab: the app is not opened here before it is. */
		expect(await takenState(state, Date.now())).toBe('pending');
		vi.stubGlobal('sessionStorage', first);
		await settleTaken(true);
		vi.stubGlobal('sessionStorage', second);
		expect(await takenState(state, Date.now())).toBe('done');

		/* The tab that took them, loaded again under its own state: an onboarding like any other. */
		vi.stubGlobal('sessionStorage', first);
		const again = new OnboardingController('add_account');
		expect(await again.resumeMoodle(state)).not.toBe('elsewhere');
	});

	it('waits for nothing once the tab that took the tokens gave its setup up', async () => {
		const kept = new Map<string, string>();
		const storage = {
			get length() {
				return kept.size;
			},
			key: (i: number) => [...kept.keys()][i] ?? null,
			getItem: (key: string) => kept.get(key) ?? null,
			setItem: (key: string, value: string) => void kept.set(key, value),
			removeItem: (key: string) => void kept.delete(key)
		};
		vi.stubGlobal('sessionStorage', storage);
		const { state } = await launched(null);
		await leaveTokens(state, tokens, Date.now());
		expect(await takeTokens(state, Date.now())).toEqual(tokens);
		await settleTaken(false);
		vi.stubGlobal('sessionStorage', undefined);
		expect(await takenState(state, Date.now())).toBe('none');
	});

	it('waits a bounded time for a tab that took the tokens and never settled', async () => {
		const kept = new Map<string, string>();
		const storage = {
			get length() {
				return kept.size;
			},
			key: (i: number) => [...kept.keys()][i] ?? null,
			getItem: (key: string) => kept.get(key) ?? null,
			setItem: (key: string, value: string) => void kept.set(key, value),
			removeItem: (key: string) => void kept.delete(key)
		};
		vi.stubGlobal('sessionStorage', storage);
		const { state } = await launched(null);
		await leaveTokens(state, tokens, Date.now());
		expect(await takeTokens(state, Date.now())).toEqual(tokens);
		/* That tab is closed before it stores the setup: its mark stays pending for the state's time. */
		vi.stubGlobal('sessionStorage', undefined);
		expect(await takenState(state, Date.now())).toBe('pending');
		const since = Date.now();
		expect(await waitForTaken(state, { everyMs: 20, atMostMs: 200 })).toBe('waited');
		expect(Date.now() - since).toBeLessThan(2000);
		/* Settled meanwhile: the wait ends at once. */
		vi.stubGlobal('sessionStorage', storage);
		await settleTaken(true);
		vi.stubGlobal('sessionStorage', undefined);
		expect(await waitForTaken(state, { everyMs: 20, atMostMs: 200 })).toBe('settled');
	});

	it('leaves no mark for tokens it could not read', async () => {
		const kept = new Map<string, string>();
		vi.stubGlobal('sessionStorage', {
			get length() {
				return kept.size;
			},
			key: (i: number) => [...kept.keys()][i] ?? null,
			getItem: (key: string) => kept.get(key) ?? null,
			setItem: (key: string, value: string) => void kept.set(key, value),
			removeItem: (key: string) => void kept.delete(key)
		});
		const { state } = await launched(null);
		await leaveTokens(state, { token: 'only half' } as unknown as typeof tokens, Date.now());
		expect(await takeTokens(state, Date.now())).toBeUndefined();
		/* Another tab waits for nothing: no tokens were taken. */
		vi.stubGlobal('sessionStorage', undefined);
		expect(await takenState(state, Date.now())).toBe('none');
	});

	it('keeps the tokens in hand where the tab cannot name the state it took', async () => {
		vi.stubGlobal('sessionStorage', {
			length: 0,
			key: () => null,
			getItem: () => null,
			setItem: () => {
				throw new DOMException('full', 'QuotaExceededError');
			},
			removeItem: () => undefined
		});
		const { state } = await launched(null);
		await leaveTokens(state, tokens, Date.now());
		expect(await takeTokens(state, Date.now())).toEqual(tokens);
		/* No mark either, so no other tab takes it for another's. */
		vi.stubGlobal('sessionStorage', undefined);
		expect(await takenState(state, Date.now())).toBe('none');
	});

	it('comes back to the e-learning step as it was when the sign-in is left with Back', async () => {
		const { state } = await launched(null);
		const flow = new OnboardingController('add_account');
		const complete = vi.spyOn(flow, 'completeElearning');
		expect(await flow.resumeMoodle(state)).toBe('restored');
		expect(flow.step).toBe('elearning');
		expect(flow.pickedCareers.map(({ id }) => id)).toEqual([1, 3]);
		expect(flow.moodleModalOpen).toBe(false);
		expect(flow.elearningError).toBeNull();
		expect(complete).not.toHaveBeenCalled();
	});

	it('puts the progress back and shows the failure the sign-in noted, by its code', async () => {
		const { state } = await launched(null);
		await leaveFailure(state, 'signin_failed', Date.now());
		const flow = new OnboardingController('add_account');
		const complete = vi.spyOn(flow, 'completeElearning');
		expect(await flow.resumeMoodle(state)).toBe('failed');
		expect(flow.step).toBe('elearning');
		expect(flow.pickedCareers.map(({ id }) => id)).toEqual([1, 3]);
		expect(flow.elearningError).toBe('signin_failed');
		expect(flow.elearningStatus).toBe('idle');
		expect(flow.moodleModalOpen).toBe(true);
		expect(complete).not.toHaveBeenCalled();

		// Walking back through the steps closes the failure with its step.
		flow.back();
		expect(flow.step).not.toBe('elearning');
		expect(flow.moodleModalOpen).toBe(false);
	});

	it('shows no text an address carries, only the failure it names', async () => {
		const { state } = await launched(null);
		const flow = new OnboardingController('add_account');
		expect(await flow.resumeMoodle(state, 'Your account is locked: call +39…')).toBe('failed');
		expect(flow.elearningError).toBe('unknown');
	});

	it('never resumes another kind of onboarding', async () => {
		const { state } = await launched(null);
		await leaveTokens(state, tokens, Date.now());
		const other = new OnboardingController('first_launch');
		expect(await other.resumeMoodle(state)).toBe('none');
		expect(other.step).toBe('welcome');
		expect(await takeTokens(state, Date.now())).toBeUndefined();
	});

	it('takes the tokens sealed while the tab slept, for a sign-in it opened, once', async () => {
		const { flow, state } = await launched({} as Window);
		const complete = vi.spyOn(flow, 'completeElearning').mockResolvedValue(true);
		expect(await flow.claimMoodleTokens()).toBe(false);

		const elsewhere = randomUUID();
		await openHandoff(elsewhere, undefined, Date.now());
		await leaveTokens(elsewhere, tokens, Date.now());
		expect(await flow.claimMoodleTokens()).toBe(false);

		await leaveTokens(state, tokens, Date.now());
		const [first, second] = await Promise.all([
			flow.claimMoodleTokens(),
			takeTokens(state, Date.now())
		]);
		expect(first).toBe(true);
		expect(second).toBeUndefined();
		expect(complete).toHaveBeenCalledWith(tokens);
	});

	it('says the sign-in failed when the tokens it sealed cannot be read, woken or loaded again', async () => {
		const handoff = await import('./moodleHandoffStore.ts');
		const awake = await launched({} as Window);
		const resumed = await launched(null);
		await leaveTokens(awake.state, tokens, Date.now());
		await leaveTokens(resumed.state, tokens, Date.now());
		vi.spyOn(handoff, 'takeTokens').mockResolvedValue('failed');

		const complete = vi.spyOn(awake.flow, 'completeElearning');
		expect(await awake.flow.claimMoodleTokens()).toBe(false);
		expect(awake.flow.elearningError).toBe('signin_failed');
		expect(awake.flow.moodleModalOpen).toBe(true);
		expect(awake.flow.moodle.opens(awake.state)).toBe(false);
		expect(complete).not.toHaveBeenCalled();

		const flow = new OnboardingController('add_account');
		expect(await flow.resumeMoodle(resumed.state)).toBe('failed');
		expect(flow.step).toBe('elearning');
		expect(flow.elearningError).toBe('signin_failed');
		expect(flow.moodleModalOpen).toBe(true);
	});

	it('seals the progress again, under a new state, only when the tab goes forward to the sign-in', async () => {
		const first = await launched(null);
		const flow = new OnboardingController('add_account');
		expect(await flow.resumeMoodle(first.state)).toBe('restored');
		const next = flow.moodle.nextState();
		expect(next).not.toBe(first.state);
		expect(await keptStates()).not.toContain(next);

		/* The address is the sign-in's by then: the one to come back to is given. */
		Object.assign(window.location, {
			pathname: '/login/moodle-remote',
			search: `?state=${first.state}&same=1`
		});
		const away = flow.moodle.leaveAgain(new URL('https://app.example/login?step=elearning'));
		expect(away?.state).toBe(next);
		expect(opened(away?.url ?? '')).toEqual({
			state: next,
			back: `/login?step=elearning&moodle_state=${next}`,
			same: '1'
		});
		expect(await away?.kept).toBe(true);
		await vi.waitFor(async () => expect(await keptStates()).not.toContain(first.state));
		expect(await handoffOpen(first.state, Date.now())).toBe(false);
		expect(await leaveTokens(first.state, tokens, Date.now())).toBe(false);
		expect(await handoffOpen(next, Date.now())).toBe(true);
		/* What still ends in the page meanwhile leaves what it sealed for the sign-in alone. */
		flow.moodle.forget();
		await new Promise((done) => setTimeout(done, 20));
		expect(await keptStates()).toContain(next);

		const again = new OnboardingController('add_account');
		expect(await again.resumeMoodle(next)).toBe('restored');
		expect(again.pickedCareers.map(({ id }) => id)).toEqual([1, 3]);
		again.dispose();
		await vi.waitFor(async () => expect(await keptStates()).not.toContain(next));
	});

	it('stays, for another sign-in to open, when the progress cannot be sealed again', async () => {
		const first = await launched(null);
		const flow = new OnboardingController('add_account');
		const from = new URL('https://app.example/login?step=elearning');
		expect(flow.moodle.leaveAgain(from)).toBeUndefined();
		await flow.resumeMoodle(first.state);
		const handoff = await import('./moodleHandoffStore.ts');
		vi.spyOn(handoff, 'openHandoff').mockResolvedValue(false);
		const away = flow.moodle.leaveAgain(from);
		expect(await away?.kept).toBe(false);
		expect(flow.moodle.leaving).toBe(false);
		expect(flow.moodle.nextState()).not.toBe(away?.state);
	});

	it('opens no sign-in under a state whose tokens were taken', async () => {
		const { state } = await launched(null);
		expect(await handoffOpen(state, Date.now())).toBe(true);
		await leaveTokens(state, tokens, Date.now());
		await takeTokens(state, Date.now());
		expect(await handoffOpen(state, Date.now())).toBe(false);
	});

	it('forgets the progress as the page goes, unless it goes to the sign-in', async () => {
		const leaving = await launched(null);
		leaving.flow.moodle.leavingPage();
		expect(await keptStates()).toContain(leaving.state);

		const now = Date.now();
		const popup = await launched({} as Window);
		vi.spyOn(Date, 'now').mockReturnValue(now);
		popup.flow.moodle.leavingPage();
		expect(await keptStates()).toContain(popup.state);

		vi.spyOn(Date, 'now').mockReturnValue(now + 60_000);
		popup.flow.moodle.leavingPage();
		await vi.waitFor(async () => expect(await keptStates()).not.toContain(popup.state));
	});
});

describe('linking a service', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('says in the app’s words that a service answered with a page, not in the code’s', async () => {
		vi.stubGlobal('fetch', async () => new Response('<!doctype html><p>Accedi</p>'));
		const flow = new OnboardingController('first_launch');
		expect(await flow.submitMensa('m.rossi@campus.unimib.it', 'demo')).toBe(false);
		expect(flow.mensaStatus).toBe('idle');
		expect(flow.mensaError).toBe(m.common_error_site_changed());
		expect(await flow.sendAffluencesLink('m.rossi@campus.unimib.it')).toBe(false);
		expect(flow.affluencesError).toBe(m.common_error_site_changed());
		flow.coffeecAppPhone = '333 000 0000';
		flow.coffeecAppPassword = 'demo';
		expect(await flow.submitCoffeecApp()).toBe(false);
		expect(flow.coffeecAppError).toBe(m.common_error_site_changed());
	});

	it.each([
		[401, true, null],
		[400, false, m.auth_error_unknown],
		[403, false, m.auth_error_unknown],
		[503, false, m.common_error_unavailable]
	])(
		'CoffeecApp answers %i: a wrong password only where it is one',
		async (status, wrong, said) => {
			vi.stubGlobal('fetch', async () => Response.json({}, { status }));
			const flow = new OnboardingController('first_launch');
			flow.coffeecAppPhone = '333 000 0000';
			flow.coffeecAppPassword = 'made up';
			expect(await flow.submitCoffeecApp()).toBe(false);
			expect([flow.coffeecAppBadCredentials, flow.coffeecAppError]).toEqual([
				wrong,
				said?.() ?? null
			]);
		}
	);

	it.each([
		[401, undefined, true, null],
		[403, undefined, false, m.auth_error_unknown],
		[400, 'Parole della mensa', false, m.mensa_sign_in_failed],
		[503, 'Parole della mensa', false, m.common_error_unavailable]
	])('the canteen answers %i (%s): in the app’s words', async (status, messaggio, wrong, said) => {
		vi.stubGlobal('fetch', async () => Response.json({ status: 'error', messaggio }, { status }));
		const flow = new OnboardingController('first_launch');
		expect(await flow.submitMensa('m.rossi@campus.unimib.it', 'made up')).toBe(false);
		expect([flow.mensaBadCredentials, flow.mensaError]).toEqual([wrong, said?.() ?? null]);
	});

	it('says when to try again after too many tries', async () => {
		vi.stubGlobal('fetch', async () => Response.json({}, { status: 429 }));
		const flow = new OnboardingController('first_launch');
		flow.coffeecAppPhone = '333 000 0000';
		flow.coffeecAppPassword = 'made up';
		await flow.submitCoffeecApp();
		await flow.submitMensa('m.rossi@campus.unimib.it', 'made up');
		const wait = m.settings_pin_wait({ time: '' }).replace(/[\s.]+$/, '');
		expect(flow.coffeecAppBadCredentials || flow.mensaBadCredentials).toBe(false);
		expect(flow.coffeecAppError).toContain(wait);
		expect(flow.mensaError).toContain(wait);
	});

	describe('the library', () => {
		const refusal = (status: number) => new AffluencesError(new ApiFailure(status, undefined, 'x'));
		/** No two alike: the browser keeps its key from one test to the next. */
		let keys = 0;
		const affluences = () => {
			return {
				checkIn: vi
					.spyOn(AffluencesAccountApi.prototype, 'checkIn')
					.mockImplementation(async () => ({ apiKey: `made-up-key-${++keys}` }) as never),
				ask: vi.spyOn(AffluencesAccountApi.prototype, 'requestEmailValidation'),
				poll: vi.spyOn(AffluencesAccountApi.prototype, 'pollEmailValidation')
			};
		};
		const sent = { requestUuid: 'u' } as never;

		/** A press begins; the function given back ends it. */
		const holds = () => {
			let lift!: () => void;
			press.over = new Promise((resolve) => (lift = resolve));
			return lift;
		};
		/** The window as the link was sent and the student opens it elsewhere. */
		const awaiting = async () => {
			const asked = affluences();
			asked.ask.mockResolvedValue(sent);
			asked.poll.mockResolvedValue({ authToken: 'made-up' } as never);
			const flow = new OnboardingController('first_launch');
			await flow.sendAffluencesLink('m.rossi@campus.unimib.it');
			flow.affluencesModalOpen = true;
			return { flow, ...asked };
		};

		afterEach(() => {
			press.over = Promise.resolve();
			vi.useRealTimers();
			vi.restoreAllMocks();
		});

		it('says that it is linked, and closes its window, only once no press is under way', async () => {
			const { flow, ask, poll } = await awaiting();
			let lift = holds();
			const told = flow.verifyAffluencesLink(true);
			await vi.waitFor(() => expect(flow.affluencesLinked).not.toBeNull());
			expect(flow.affluencesStatus).toBe('awaiting_action');
			// That press asks for nothing more.
			expect(await flow.sendAffluencesLink()).toBe(false);
			expect(await flow.verifyAffluencesLink()).toBe(false);
			expect([ask.mock.calls.length, poll.mock.calls.length]).toEqual([1, 1]);
			expect(flow.affluencesStatus).toBe('awaiting_action');
			lift();
			expect(await told).toBe(true);
			expect(flow.affluencesStatus).toBe('connected');

			vi.useFakeTimers();
			lift = holds();
			flow.closeAffluencesModalSoon();
			await vi.advanceTimersByTimeAsync(1000);
			expect(flow.affluencesModalOpen).toBe(true);
			lift();
			await vi.advanceTimersByTimeAsync(0);
			expect(flow.affluencesModalOpen).toBe(false);
		});

		it('is not closed for the time before once it is opened again', async () => {
			const { flow } = await awaiting();
			await flow.verifyAffluencesLink();
			vi.useFakeTimers();
			flow.closeAffluencesModalSoon();
			flow.affluencesModalOpen = false;
			flow.openAffluencesModal();
			await vi.advanceTimersByTimeAsync(1000);
			expect(flow.affluencesModalOpen).toBe(true);
		});

		it.each([
			{ what: 'the check', call: 'poll', answer: { authToken: 'made-up' } },
			{ what: 'the check, refused', call: 'poll', answer: refusal(429) },
			{ what: 'the request', call: 'ask', answer: { requestUuid: 'of another' } },
			{ what: 'the request, refused', call: 'ask', answer: refusal(429) }
		] as const)(
			'gives another student nothing of a late answer to $what',
			async ({ call, answer }) => {
				const { flow, ...asked } = await awaiting();
				flow.useEsse3(signedIn([bachelor]));
				let come!: () => void;
				asked[call].mockReturnValue(
					new Promise((resolve, reject) => {
						come = () => (answer instanceof Error ? reject(answer) : resolve(answer));
					}) as never
				);
				const late = call === 'poll' ? flow.verifyAffluencesLink() : flow.sendAffluencesLink();
				await vi.waitFor(() => expect(asked[call].mock.calls.length).toBe(call === 'poll' ? 1 : 2));
				const other = { ...signedIn([bachelor]), username: 'g.verdi@campus.unimib.it' };
				vi.spyOn(session, 'verifyEsse3').mockResolvedValue({ ok: true, session: other });
				flow.esse3Email = other.username;
				flow.esse3Password = 'password';
				await flow.submitEsse3();
				come();
				expect(await late).toBe(false);
				expect(flow).toMatchObject({
					affluencesLinked: null,
					affluencesUuid: null,
					affluencesStatus: 'idle',
					affluencesError: null
				});
			}
		);

		it('says at once to who asked that it is linked', async () => {
			const { flow } = await awaiting();
			holds();
			expect(await flow.verifyAffluencesLink()).toBe(true);
			expect(flow.affluencesStatus).toBe('connected');
		});

		it('stays linked where another link was being sent just then', async () => {
			const { flow, ask } = await awaiting();
			let answer!: (sent: never) => void;
			ask.mockReturnValue(new Promise((resolve) => (answer = resolve)));
			const again = flow.sendAffluencesLink();
			expect(await flow.verifyAffluencesLink(true)).toBe(true);
			answer(sent);
			expect(await again).toBe(false);
			expect(flow.affluencesStatus).toBe('connected');
		});

		it('gets the link with a new key where this browser’s is refused, once', async () => {
			const { ask, checkIn } = affluences();
			ask.mockRejectedValueOnce(refusal(401)).mockResolvedValueOnce(sent);
			const flow = new OnboardingController('first_launch');
			expect(await flow.sendAffluencesLink('m.rossi@campus.unimib.it')).toBe(true);
			expect(flow.affluencesError).toBeNull();
			const [first, second] = ask.mock.calls.map(([, auth]) => auth.apiKey);
			expect(second).not.toBe(first);

			checkIn.mockClear();
			ask.mockReset().mockRejectedValue(refusal(401));
			expect(await flow.sendAffluencesLink('m.rossi@campus.unimib.it')).toBe(false);
			expect(ask).toHaveBeenCalledTimes(2);
			expect(checkIn).toHaveBeenCalledOnce();
			// No session ended: there was none.
			expect(flow.affluencesError).toBe(m.common_error_rejected());
		});

		it('says to wait a minute after too many tries', async () => {
			const { ask, poll } = affluences();
			ask.mockRejectedValueOnce(refusal(429)).mockResolvedValueOnce(sent);
			poll.mockRejectedValueOnce(refusal(429));
			const flow = new OnboardingController('first_launch');
			expect(await flow.sendAffluencesLink('m.rossi@campus.unimib.it')).toBe(false);
			expect(ask).toHaveBeenCalledOnce();
			expect(flow.affluencesError).toBe(m.library_error_rate_limited_body());
			expect(await flow.sendAffluencesLink('m.rossi@campus.unimib.it')).toBe(true);
			expect(await flow.verifyAffluencesLink()).toBe(false);
			expect(flow.affluencesError).toBe(m.library_error_rate_limited_body());
		});
	});
});

describe('showCourseYear', () => {
	it('keeps a year chosen before the plan is read, and shows only one the plan has', () => {
		const flow = new OnboardingController('add_account');
		flow.useEsse3(signedIn([bachelor]));
		flow.showCourseYear(3);
		expect(flow.courseYears).toEqual({ 1: 3 });
		expect(flow.shownCourseYear()).toBeUndefined();
	});
});

describe('stepHref', () => {
	it('drops what the sign-in brought back, keeping the rest', () => {
		const url = stepHref(
			'https://mybicocca.example/login?step=elearning&moodle_state=abc&elearning_error=x&tour=1',
			'elearning_courses',
			'2'
		);
		expect(url.search).toBe('?step=elearning_courses&tour=1&year=2');
	});
});
