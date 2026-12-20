import { afterNavigate, pushState, replaceState } from '$app/navigation';
import { untrack } from 'svelte';
import { SvelteSet, SvelteURLSearchParams } from 'svelte/reactivity';
import type { OnboardingController, OnboardingStep } from './onboarding.svelte.ts';

/** The query parameter that names the step on screen, so each step has its own address. */
const STEP_PARAM = 'step';
/** The query parameter that names the year on screen, on the steps that go through the years. */
const YEAR_PARAM = 'year';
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

/** The page's own address with the step and year set, or the year dropped; other parameters stay. */
function writeUrl(
	from: { href: string },
	step: OnboardingStep,
	year: string | undefined,
	mode: 'push' | 'replace'
): void {
	const url = new URL(from.href);
	url.searchParams.set(STEP_PARAM, step);
	if (year === undefined) url.searchParams.delete(YEAR_PARAM);
	else url.searchParams.set(YEAR_PARAM, year);
	// eslint-disable-next-line svelte/no-navigation-without-resolve -- the current page's own address
	if (mode === 'push') pushState(url, {});
	// eslint-disable-next-line svelte/no-navigation-without-resolve -- the current page's own address
	else replaceState(url, {});
}

/*
 * Gives each step, and each year of the courses, an address, so the browser's back and forward move
 * between them. A step's data lives in memory, so a reload starts over at the first step, unless the
 * address names a step that keeps nothing (the language and theme ones). Returns the
 * Back action: history when the step before is one the user came from, otherwise a step back inside
 * the current one.
 */
export function syncStepUrl(flow: OnboardingController, years?: YearUrl): { back: () => void } {
	const visited = new SvelteSet<OnboardingStep>();
	let started = false;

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
