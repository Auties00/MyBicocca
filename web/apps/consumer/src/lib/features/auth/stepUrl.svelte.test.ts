import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OnboardingController, OnboardingStep } from './onboarding.svelte.ts';
import type { Departure } from './signInDocument.ts';
import { markedState, syncStepUrl } from './stepUrl.svelte.ts';

const ORIGIN = 'https://mybicocca.example';
const STEPS: OnboardingStep[] = ['welcome', 'esse3', 'courses', 'elearning', 'elearning_courses'];

/** The tab's history: its entries' addresses, and the one on screen. */
const tab = vi.hoisted(() => ({
	entries: [] as string[],
	at: 0,
	/** The state kept in the entry on screen. */
	page: { state: {} as Record<string, unknown> },
	popped: undefined as (() => void) | undefined
}));

vi.mock('$app/state', () => ({ page: tab.page }));

vi.mock('$app/navigation', () => {
	const path = (url: URL) => url.pathname + url.search;
	return {
		pushState: async (url: URL | string) => {
			tab.entries.splice(tab.at + 1, Infinity, path(new URL(url, ORIGIN)));
			tab.at += 1;
		},
		replaceState: async (url: URL) => {
			tab.entries[tab.at] = path(url);
			tab.page.state = {};
		},
		goto: async (href: string, options: { replace: boolean; state: Record<string, unknown> }) => {
			expect(options).toMatchObject({ replace: true, shallow: true, persistState: true });
			tab.entries[tab.at] = path(new URL(href, ORIGIN));
			tab.page.state = options.state;
		}
	};
});

const leaveDocument = vi.hoisted(() => vi.fn());
vi.mock('./signInDocument.ts', () => ({ leaveDocument, leavingDocument: () => false }));

/** The browser's Back, `by` entries, within this page. */
function goBack(by = 1) {
	tab.at -= by;
	tab.popped?.();
}

/** An onboarding on its first step, as a page that loads again has it before its progress is read. */
function onboarding() {
	const flow = {
		steps: STEPS,
		step: 'welcome' as OnboardingStep,
		stepsBefore: (step: OnboardingStep) => STEPS.slice(0, STEPS.indexOf(step)),
		jumpTo: vi.fn((step: OnboardingStep) => {
			flow.step = step;
		})
	};
	return flow;
}

/** Ends the onboardings of a test: their effects have no component to end with. */
const ends: Array<() => void> = [];

function loadedOn(entries: string[], at: number, moodleState?: string, returned = false) {
	tab.page.state = moodleState === undefined ? {} : { moodleState };
	tab.entries = [...entries];
	tab.at = at;
	const flow = onboarding();
	const choose = vi.fn<(year: string) => void>();
	const years = { shown: () => undefined, choose };
	let nav!: ReturnType<typeof syncStepUrl>;
	ends.push(
		$effect.root(() => {
			nav = syncStepUrl(flow as unknown as OnboardingController, years, returned);
		})
	);
	tab.popped = nav.traversed;
	nav.hold();
	return { flow, nav, choose };
}

beforeEach(() => {
	vi.stubGlobal('window', {
		get location() {
			return new URL(tab.entries[tab.at], ORIGIN);
		}
	});
});

afterEach(() => {
	for (const end of ends.splice(0)) end();
	vi.unstubAllGlobals();
});

describe('syncStepUrl, around an E-Learning sign-in in this tab', () => {
	const back = '/login?step=elearning&moodle_state=abc';
	const walked = [
		'/login?step=welcome',
		'/login?step=esse3',
		'/login?step=courses&year=2',
		'/login?step=courses&year=3',
		'/login?step=elearning',
		'/login/moodle-remote?state=abc'
	];

	it('leaves from the entry on screen, those before it untouched', async () => {
		const { nav } = loadedOn(walked.slice(0, 5), 4);
		await nav.mark('abc');
		expect(tab.entries).toEqual(walked.slice(0, 5));
		expect(markedState()).toBe('abc');
		expect(tab.at).toBe(4);
	});

	it('goes to the sign-in on an entry of its own, in a document of its own', async () => {
		const to: Departure = {
			state: 'abc',
			url: `${ORIGIN}/login/moodle-remote?state=abc`,
			kept: Promise.resolve(true)
		};
		const { nav } = loadedOn(walked.slice(0, 5), 4);
		leaveDocument.mockClear();
		await nav.leave(to);
		expect(tab.entries).toEqual(walked);
		expect(tab.at).toBe(5);
		expect(leaveDocument).toHaveBeenCalledExactlyOnceWith(to);

		/* Back pressed while the entry is named: none is added, and the page still loads again. */
		const early = loadedOn(walked.slice(0, 5), 4);
		leaveDocument.mockClear();
		const left = early.nav.leave(to);
		tab.at = 3;
		await left;
		expect(tab.entries).toEqual(walked.slice(0, 5));
		expect(leaveDocument).toHaveBeenCalledExactlyOnceWith(to);
	});

	it('goes on from that entry without adding any, and Back goes through the years', () => {
		const { flow, nav, choose } = loadedOn(walked, 4, 'abc');
		flow.jumpTo('elearning');
		nav.release('elearning', 'def');
		expect(markedState()).toBe('def');
		/* Entries a script adds are skipped by the browser's Back until the page is touched. */
		expect(tab.entries).toEqual([
			...walked.slice(0, 4),
			'/login?step=elearning',
			'/login/moodle-remote?state=abc'
		]);
		expect(tab.at).toBe(4);

		goBack();
		expect(flow.step).toBe('courses');
		expect(choose).toHaveBeenLastCalledWith('3');
		goBack();
		expect(choose).toHaveBeenLastCalledWith('2');
		goBack(2);
		expect(flow.step).toBe('welcome');
	});

	it('shows the step Back was pressed to while the progress was read', () => {
		const { flow, nav, choose } = loadedOn(walked, 4, 'abc');
		goBack();
		expect(flow.jumpTo).not.toHaveBeenCalled();
		expect(tab.entries).toEqual(walked);

		flow.jumpTo('elearning');
		nav.release('elearning');
		expect(flow.step).toBe('courses');
		expect(choose).toHaveBeenLastCalledWith('3');
		expect(tab.entries).toEqual(walked);
	});

	it('goes on from the entry two quick presses of Back loaded, which names no state', () => {
		const { flow, nav, choose } = loadedOn(walked, 3, undefined, true);
		flow.jumpTo('elearning');
		nav.release('elearning', 'def');
		expect(flow.step).toBe('courses');
		expect(choose).toHaveBeenLastCalledWith('3');
		expect(tab.entries).toEqual(walked);
	});

	it('adds the steps on the way where the sign-in went back to an entry of its own', () => {
		const { flow, nav } = loadedOn([back], 0);
		flow.jumpTo('elearning');
		nav.release('elearning');
		expect(tab.entries).toEqual([
			'/login?step=welcome',
			'/login?step=esse3',
			'/login?step=courses',
			'/login?step=elearning'
		]);
	});

	it('starts over on the entry it loaded on when nothing was kept', () => {
		const { nav } = loadedOn(walked, 4, 'abc');
		nav.release();
		expect(tab.entries[4]).toBe('/login?step=welcome');
		expect(tab.at).toBe(4);
	});
});
