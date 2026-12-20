import { afterNavigate, pushState, replaceState } from '$app/navigation';
import { page } from '$app/state';
import { untrack } from 'svelte';
import { SvelteSet, SvelteURLSearchParams } from 'svelte/reactivity';
import type { OnboardingController, OnboardingStep } from './onboarding.svelte.ts';
import { STEP_PARAM, YEAR_PARAM, stepHref } from './stepHref.ts';

/**
 * The steps a reload comes back to: they keep nothing in memory, and picking a language reloads
 * the page on its step.
 */
const RESUMABLE: ReadonlySet<OnboardingStep> = new Set<OnboardingStep>(['language', 'theme']);

/** The course year on screen, and how a year the browser went back or forward to is chosen. */
export interface YearUrl {
	/** The year on screen while the courses step is up, undefined otherwise. */
	shown: () => string | undefined;
	choose: (year: string) => void;
}

/** How many entries this page's onboarding has added to the history before the one on screen. */
function depth(): number {
	const value = (page.state as { onboardingDepth?: unknown }).onboardingDepth;
	return typeof value === 'number' ? value : 0;
}

function writeUrl(
	from: { href: string },
	step: OnboardingStep,
	year: string | undefined,
	mode: 'push' | 'replace',
	at = mode === 'push' ? depth() + 1 : depth()
): void {
	const url = stepHref(from.href, step, year);
	const state = { onboardingDepth: at } as App.PageState;
	// eslint-disable-next-line svelte/no-navigation-without-resolve -- the current page's own address
	if (mode === 'push') pushState(url, state);
	// eslint-disable-next-line svelte/no-navigation-without-resolve -- the current page's own address
	else replaceState(url, state);
}

/*
 * Gives each step, and each year of the courses, an address, so the browser's back and forward move
 * between them. A step's data lives in memory, so a reload starts over at the first step, unless the
 * address names a step that keeps nothing (the language and theme ones). Returns the
 * Back action: history when the step before is one the user came from, otherwise a step back inside
 * the current one.
 */
export function syncStepUrl(
	flow: OnboardingController,
	years?: YearUrl
): {
	back: () => void;
	hold: () => void;
	release: (resumed?: OnboardingStep) => void;
	rewind: () => Promise<void>;
	mark: (href: string) => void;
} {
	const visited = new SvelteSet<OnboardingStep>();
	let started = false;
	/* While an E-Learning sign-in's return is read, the address waits for where it lands. */
	let held = false;

	/* Back on the step the page reloaded on, with the steps before it there to go back to. */
	const resumed = new SvelteURLSearchParams(window.location.search).get(STEP_PARAM);
	const resumeAt = flow.steps.findIndex((step) => step === resumed);
	if (resumeAt > 0 && RESUMABLE.has(flow.steps[resumeAt])) {
		for (const step of flow.steps.slice(0, resumeAt)) visited.add(step);
		flow.jumpTo(flow.steps[resumeAt]);
	}

	/* One write for the step and its year together: two writes would race on the address bar. */
	$effect(() => {
		const step = flow.step;
		const year = years?.shown();
		untrack(() => {
			if (held) return;
			visited.add(step);
			const current = new SvelteURLSearchParams(window.location.search);
			if (!started) {
				started = true;
				writeUrl(window.location, step, year, 'replace');
			} else if (current.get(STEP_PARAM) !== step) {
				writeUrl(window.location, step, year, 'push');
			} else if (year !== undefined && current.get(YEAR_PARAM) !== year) {
				writeUrl(window.location, step, year, current.has(YEAR_PARAM) ? 'push' : 'replace');
			}
		});
	});

	/* The step first, then its year: a year belongs to the step it is read on. */
	afterNavigate(({ type, to }) => {
		if (type !== 'popstate' || !to) return;
		const target = to.url.searchParams.get(STEP_PARAM);
		if (target !== null && target !== flow.step) {
			const step = flow.steps.find((candidate) => candidate === target);
			if (step === undefined || !visited.has(step)) {
				writeUrl(window.location, flow.step, years?.shown(), 'replace');
				return;
			}
			flow.jumpTo(step);
		}
		const yearTarget = to.url.searchParams.get(YEAR_PARAM);
		if (years && yearTarget !== null && yearTarget !== years.shown()) years.choose(yearTarget);
	});

	return {
		/** Writes nothing while the onboarding reads what an E-Learning sign-in brought back. */
		hold() {
			held = true;
		},
		/**
		 * Writes the address again. With `resumed` (the onboarding put back on that step after the
		 * sign-in), the history is rebuilt as the student walked it: an entry for each step on the
		 * way, this page's own, so Back goes through them with nothing lost.
		 */
		release(resumed?: OnboardingStep) {
			held = false;
			started = true;
			if (resumed === undefined) {
				visited.add(flow.step);
				writeUrl(window.location, flow.step, years?.shown(), 'replace');
				return;
			}
			const walk = [...flow.stepsBefore(resumed), resumed];
			walk.forEach((step, index) => {
				visited.add(step);
				writeUrl(window.location, step, undefined, index === 0 ? 'replace' : 'push', index);
			});
		},
		/**
		 * Goes back to the entry this page's onboarding started on, before this tab leaves for the
		 * sign-in: going there adds its entry after this one, and drops those after it.
		 */
		rewind() {
			const count = depth();
			if (count <= 0) return Promise.resolve();
			return new Promise<void>((resolve) => {
				const done = () => {
					window.removeEventListener('popstate', done);
					clearTimeout(timer);
					resolve();
				};
				const timer = setTimeout(done, 1_000);
				window.addEventListener('popstate', done);
				history.go(-count);
			});
		},
		/** Puts `href` (this page's own) on the entry on screen, as the first of this onboarding. */
		mark(href: string) {
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- the current page's own address
			replaceState(href, { onboardingDepth: 0 } as App.PageState);
		},
		back() {
			if (flow.hasInFlightWork) return;
			const withinStep =
				(flow.step === 'protection' && flow.protectionStage === 'ask_timeout') ||
				(flow.step === 'theme' && flow.themeStage === 'brightness') ||
				(flow.step === 'friends' && flow.friendImport !== null);
			if (withinStep) flow.back();
			else history.back();
		}
	};
}
