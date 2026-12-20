import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Career } from '#lib/data/account.ts';
import type { VerifiedEsse3Session } from '#lib/data/session.svelte.ts';
import { memoryStorage } from '#lib/testing/storage.ts';
import { leaveTokens, savedStates } from './moodleHandoff.ts';
import {
	ADD_ACCOUNT_STEPS,
	FIRST_LAUNCH_STEPS,
	OnboardingController,
	isValidUniversityEmail
} from './onboarding.svelte.ts';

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
		expect(FIRST_LAUNCH_STEPS.indexOf('mensa')).toBeLessThan(
			FIRST_LAUNCH_STEPS.indexOf('affluences')
		);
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
			'mensa',
			'affluences',
			'coffeecapp',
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
	const tokens = { wsToken: 'ws', privateToken: null };

	/** A browser tab: its storages, its address, and what `window.open` gives. */
	function tab(opened: Window | null, local = memoryStorage()) {
		const open = vi.fn<(url: string) => Window | null>(() => opened);
		const assign = vi.fn<(url: string) => void>();
		const session = memoryStorage();
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response())
		);
		vi.stubGlobal('window', {
			open,
			sessionStorage: session,
			localStorage: local,
			location: { origin: ORIGIN, pathname: '/login', search: '?step=elearning', assign }
		});
		return { open, assign, session, local };
	}

	/** The state and return path the sign-in was opened with. */
	function opened(url: string) {
		const query = new URL(url).searchParams;
		return { state: query.get('state') ?? '', back: query.get('return') ?? '' };
	}

	function atElearning() {
		const flow = new OnboardingController('add_account');
		vi.spyOn(flow, 'loadCourses').mockResolvedValue();
		flow.useEsse3(signedIn([bachelor, ended]));
		flow.pickCareer(3, true);
		flow.showCourses(3);
		flow.jumpTo('elearning');
		return flow;
	}

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it('opens the sign-in with a one-time state, its progress saved under it', () => {
		const browser = tab({} as Window);
		const flow = atElearning();
		flow.openMoodleAuth();

		expect(browser.open).toHaveBeenCalledTimes(1);
		const { state, back } = opened(browser.open.mock.calls[0][0]);
		expect(state).not.toBe('');
		expect(back).toBe(`/login?step=elearning&moodle_state=${state}`);
		expect(browser.assign).not.toHaveBeenCalled();
		expect(savedStates(browser.session, Date.now())).toEqual([state]);
		expect(flow.opensMoodle(state)).toBe(true);
		expect(flow.opensMoodle('another')).toBe(false);
		expect(flow.opensMoodle(undefined)).toBe(true);
	});

	it('goes to the sign-in in this tab when no tab opens', () => {
		const browser = tab(null);
		atElearning().openMoodleAuth();
		expect(browser.assign).toHaveBeenCalledWith(browser.open.mock.calls[0][0]);
	});

	it('goes on from the e-learning step where the sign-in left its tokens, once', () => {
		const browser = tab(null);
		atElearning().openMoodleAuth();
		const { state } = opened(browser.open.mock.calls[0][0]);
		leaveTokens(browser.local, state, tokens, Date.now());

		// The page loads again, in the same tab: a new onboarding.
		const flow = new OnboardingController('add_account');
		const complete = vi.spyOn(flow, 'completeElearning').mockResolvedValue(true);
		expect(flow.resumeMoodle(state)).toBe(true);
		expect(flow.step).toBe('elearning');
		expect(flow.esse3Status).toBe('connected');
		expect(flow.pickedCareers.map(({ id }) => id)).toEqual([1, 3]);
		expect(flow.coursesCareerId).toBe(3);
		expect(flow.moodleModalOpen).toBe(true);
		expect(complete).toHaveBeenCalledWith(tokens);
		expect(browser.session.size).toBe(0);
		expect(browser.local.size).toBe(0);

		// Loaded again with nothing left: an onboarding like any other.
		const again = new OnboardingController('add_account');
		expect(again.resumeMoodle(state)).toBe(false);
		expect(again.step).toBe('esse3');
	});

	it('waits for the tokens, and never resumes another kind of onboarding', () => {
		const browser = tab(null);
		atElearning().openMoodleAuth();
		const { state } = opened(browser.open.mock.calls[0][0]);

		expect(new OnboardingController('add_account').resumeMoodle(state)).toBe(false);
		leaveTokens(browser.local, state, tokens, Date.now());
		expect(new OnboardingController('first_launch').resumeMoodle()).toBe(false);
		expect(browser.local.size).toBe(1);
		const flow = new OnboardingController('add_account');
		vi.spyOn(flow, 'completeElearning').mockResolvedValue(true);
		// Without a state in the address, the one this tab kept.
		expect(flow.resumeMoodle()).toBe(true);
	});

	it('takes the tokens left while the tab slept, for a sign-in it opened', () => {
		const browser = tab({} as Window);
		const flow = atElearning();
		const complete = vi.spyOn(flow, 'completeElearning').mockResolvedValue(true);
		flow.openMoodleAuth();
		expect(flow.claimMoodleTokens()).toBe(false);

		leaveTokens(browser.local, 'someone-else', tokens, Date.now());
		expect(flow.claimMoodleTokens()).toBe(false);

		const { state } = opened(browser.open.mock.calls[0][0]);
		leaveTokens(browser.local, state, tokens, Date.now());
		expect(flow.claimMoodleTokens()).toBe(true);
		expect(complete).toHaveBeenCalledWith(tokens);
		expect(flow.claimMoodleTokens()).toBe(false);
	});
});
