import { afterNavigate, pushState, replaceState } from '$app/navigation';
import { untrack } from 'svelte';
import { SvelteSet, SvelteURLSearchParams } from 'svelte/reactivity';
import type { OnboardingController, OnboardingStep } from './onboarding.svelte.ts';

/** The query parameter that names the step on screen, so each step has its own address. */
const STEP_PARAM = 'step';

/** The page's own address with only its step changed; the other parameters, such as `tour`, stay. */
function writeStep(step: OnboardingStep, from: { href: string }, mode: 'push' | 'replace'): void {
	const url = new URL(from.href);
	url.searchParams.set(STEP_PARAM, step);
	// eslint-disable-next-line svelte/no-navigation-without-resolve -- the current page's own address
	if (mode === 'push') pushState(url, {});
	// eslint-disable-next-line svelte/no-navigation-without-resolve -- the current page's own address
	else replaceState(url, {});
}

/*
 * Gives each step an address, so the browser's back and forward move between steps. A step's data
 * lives in memory, so a reload starts over at the first step. Returns the Back action: history when
 * the step before is one the user came from, otherwise a step back inside the current one.
 */
export function syncStepUrl(flow: OnboardingController): { back: () => void } {
	const visited = new SvelteSet<OnboardingStep>();
	let started = false;

	$effect(() => {
		const step = flow.step;
		untrack(() => {
			visited.add(step);
			if (!started) {
				started = true;
				writeStep(step, window.location, 'replace');
			} else if (new SvelteURLSearchParams(window.location.search).get(STEP_PARAM) !== step) {
				writeStep(step, window.location, 'push');
			}
		});
	});

	afterNavigate(({ type, to }) => {
		if (type !== 'popstate' || !to) return;
		const target = to.url.searchParams.get(STEP_PARAM);
		if (target === null || target === flow.step) return;
		const step = flow.steps.find((candidate) => candidate === target);
		if (step !== undefined && visited.has(step)) flow.jumpTo(step);
		else writeStep(flow.step, window.location, 'replace');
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
