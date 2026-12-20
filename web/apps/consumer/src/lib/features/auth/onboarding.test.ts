import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Career } from '#lib/data/account.ts';
import type { VerifiedEsse3Session } from '#lib/data/session.svelte.ts';
import { v4 as randomUUID } from 'uuid';
import { leaveTokens, openHandoff, takeProgress, takeTokens } from './moodleHandoff.ts';
import { stepHref } from './stepHref.ts';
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

/* Node has no IndexedDB: the app's stores run in memory, which here stands for the browser's. */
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

	/** A browser tab: its address, and what `window.open` gives. */
	function tab(opened: Window | null) {
		const open = vi.fn<(url: string) => Window | null>(() => opened);
		const replace = vi.fn<(url: string) => void>();
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response())
		);
		vi.stubGlobal('window', {
			open,
			location: { origin: ORIGIN, pathname: '/login', search: '?step=elearning', replace }
		});
		return { open, replace };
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

	/** Lets the sealing and the IndexedDB writes settle. */
	const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

	function atElearning() {
		const flow = new OnboardingController('add_account');
		vi.spyOn(flow, 'loadCourses').mockResolvedValue();
		flow.useEsse3(signedIn([bachelor, ended]));
		flow.pickCareer(3, true);
		flow.showCourses(3);
		flow.jumpTo('elearning');
		return flow;
	}

	/** Opens the sign-in from an onboarding at the E-Learning step, the state kept. */
	async function launched(popup: Window | null) {
		const browser = tab(popup);
		const flow = atElearning();
		const leave = vi.fn(async () => {});
		flow.leaveForSignIn = leave;
		flow.openMoodleAuth();
		await settle();
		return { browser, flow, leave, ...opened(browser.open.mock.calls[0][0]) };
	}

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it('opens the sign-in at once under the state kept for it, bound to this onboarding', async () => {
		const { browser, flow, state, back, same } = await launched({} as Window);
		expect(state).not.toBe('');
		expect(back).toBe(`/login?step=elearning&moodle_state=${state}`);
		expect(same).toBeNull();
		expect(browser.replace).not.toHaveBeenCalled();
		expect(flow.opensMoodle(state)).toBe(true);
		expect(flow.opensMoodle('another')).toBe(false);
		// Opened again, the same state: the progress is kept once.
		flow.openMoodleAuth();
		expect(opened(browser.open.mock.calls[1][0]).state).toBe(state);
	});

	it('goes to the sign-in in this tab when no tab opens, the history put back first', async () => {
		const { browser, leave, state, back } = await launched(null);
		expect(leave).toHaveBeenCalledTimes(1);
		expect(browser.replace).toHaveBeenCalledTimes(1);
		const target = opened(browser.replace.mock.calls[0][0]);
		expect(target).toEqual({ state, back, same: '1' });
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

		// Loaded again with nothing left: an onboarding like any other.
		const again = new OnboardingController('add_account');
		expect(await again.resumeMoodle(state)).toBe('none');
		expect(again.step).toBe('esse3');
		expect(again.moodleModalOpen).toBe(false);
		expect(await takeTokens(state, Date.now())).toBeUndefined();
	});

	it('puts the progress back and shows the failure the sign-in reported', async () => {
		const { state } = await launched(null);
		const flow = new OnboardingController('add_account');
		const complete = vi.spyOn(flow, 'completeElearning');
		expect(await flow.resumeMoodle(state, 'Moodle refused')).toBe('failed');
		expect(flow.step).toBe('elearning');
		expect(flow.pickedCareers.map(({ id }) => id)).toEqual([1, 3]);
		expect(flow.elearningError).toBe('Moodle refused');
		expect(flow.elearningStatus).toBe('idle');
		expect(flow.moodleModalOpen).toBe(true);
		expect(complete).not.toHaveBeenCalled();
		expect(await takeProgress(state, Date.now())).toBeUndefined();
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
