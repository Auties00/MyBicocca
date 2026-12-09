import { afterNavigate, pushState, replaceState } from '$app/navigation';
import { untrack } from 'svelte';
import { SvelteSet, SvelteURLSearchParams } from 'svelte/reactivity';
import type { OnboardingController, OnboardingStep } from './onboarding.svelte.ts';

/** The query parameter that names the step on screen, so each step has its own address. */
const STEP_PARAM = 'step';
/** The query parameter that names the course year on screen, while the courses step is shown. */
const YEAR_PARAM = 'year';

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
 * between them. A step's data lives in memory, so a reload starts over at the first step. Returns the
 * Back action: history when the step before is one the user came from, otherwise a step back inside
 * the current one.
 */
export function syncStepUrl(flow: OnboardingController, years?: YearUrl): { back: () => void } {
	const visited = new SvelteSet<OnboardingStep>();
	let started = false;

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

	afterNavigate(({ type, to }) => {
		if (type !== 'popstate' || !to) return;
		const yearTarget = to.url.searchParams.get(YEAR_PARAM);
		if (years && yearTarget !== null && yearTarget !== years.shown()) years.choose(yearTarget);
		const target = to.url.searchParams.get(STEP_PARAM);
		if (target === null || target === flow.step) return;
		const step = flow.steps.find((candidate) => candidate === target);
		if (step !== undefined && visited.has(step)) flow.jumpTo(step);
		else writeUrl(window.location, flow.step, years?.shown(), 'replace');
	});

	return {
		back() {
			if (flow.hasInFlightWork) return;
			const withinStep =
				(flow.step === 'protection' && flow.protectionStage === 'ask_timeout') ||
				(flow.step === 'friends' && flow.friendImport !== null);
			if (withinStep) flow.back();
			else history.back();
		}
	};
}
