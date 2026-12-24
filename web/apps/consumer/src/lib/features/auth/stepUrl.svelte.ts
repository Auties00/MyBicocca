import { goto, pushState, replaceState } from '$app/navigation';
import { page } from '$app/state';
import { untrack } from 'svelte';
import { SvelteSet, SvelteURLSearchParams } from 'svelte/reactivity';
import type { OnboardingController, OnboardingStep } from './onboarding.svelte.ts';
import { leaveDocument, leavingDocument, type Departure } from './signInDocument.ts';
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

/**
 * The E-Learning sign-in's state on the entry the onboarding left for it, in the entry itself rather
 * than its address: only a name, what it names is sealed (see `moodleHandoffStore.ts`).
 */
export function markedState(): string | undefined {
	const { moodleState } = page.state as { moodleState?: unknown };
	return typeof moodleState === 'string' ? moodleState : undefined;
}

function writeUrl(
	from: { href: string },
	step: OnboardingStep,
	year: string | undefined,
	mode: 'push' | 'replace'
): void {
	const url = stepHref(from.href, step, year);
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
export function syncStepUrl(
	flow: OnboardingController,
	years?: YearUrl,
	/** The page loaded to go on from the sign-in, wherever in this tab's entries (`takeReturn`). */
	returned = false
): {
	traversed: () => void;
	back: () => void;
	hold: () => void;
	release: (resumed?: OnboardingStep, nextState?: string) => void;
	mark: (state: string) => Promise<void>;
	leave: (to: Departure) => Promise<void>;
} {
	const visited = new SvelteSet<OnboardingStep>();
	let started = false;
	/* While an E-Learning sign-in's return is read, the address waits for where it lands. */
	let held = false;
	/* Whether this page loaded on the entry a page left for the sign-in, those before it kept. */
	const walked = returned || markedState() !== undefined;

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
			if (held || leavingDocument()) return;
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
	function traversed(): void {
		/* Held, `release` reads the entry the browser is on by then. */
		if (held) return;
		const query = new SvelteURLSearchParams(window.location.search);
		const target = query.get(STEP_PARAM);
		if (target !== null && target !== flow.step) {
			const step = flow.steps.find((candidate) => candidate === target);
			if (step === undefined || !visited.has(step)) {
				writeUrl(window.location, flow.step, years?.shown(), 'replace');
				return;
			}
			flow.jumpTo(step);
		}
		const yearTarget = query.get(YEAR_PARAM);
		if (years && yearTarget !== null && yearTarget !== years.shown()) years.choose(yearTarget);
	}

	return {
		/** The browser went back or forward (its `popstate`): shows the step and year of the entry it is on. */
		traversed,
		/** Writes nothing while the onboarding reads what an E-Learning sign-in brought back. */
		hold() {
			held = true;
		},
		/**
		 * Writes the address again. With `resumed`, the onboarding was put back on that step after the
		 * sign-in: its steps are gone through again with nothing lost. On the entry this tab left for
		 * the sign-in (`markedState`), the entries before are still those the student walked, now this
		 * page's. On any other (the sign-in took another entry), there are none: one is added for each
		 * step on the way.
		 */
		release(resumed?: OnboardingStep, nextState?: string) {
			held = false;
			started = true;
			if (resumed === undefined) {
				visited.add(flow.step);
				writeUrl(window.location, flow.step, years?.shown(), 'replace');
				return;
			}
			const walk = [...flow.stepsBefore(resumed), resumed];
			for (const step of walk) visited.add(step);
			if (walked) {
				const current = new SvelteURLSearchParams(window.location.search);
				const at = walk.find((step) => step === current.get(STEP_PARAM));
				if (at !== undefined && at !== resumed) {
					/* Back was pressed again meanwhile: the step it went to, its address as it is. */
					flow.jumpTo(at);
					const year = current.get(YEAR_PARAM);
					if (year !== null) years?.choose(year);
					writeUrl(window.location, at, year ?? undefined, 'replace');
					return;
				}
				writeUrl(window.location, resumed, undefined, 'replace');
				if (nextState !== undefined) void this.mark(nextState);
				return;
			}
			walk.forEach((step, index) =>
				writeUrl(window.location, step, undefined, index === 0 ? 'replace' : 'push')
			);
		},
		/**
		 * Names a sign-in's state on the entry on screen, so that a page loading on it goes on from what
		 * is sealed under it, if anything is. The entries before stay as they are: they belong to
		 * whichever page is on this one. Entries added again by a script would not do: the browser's
		 * Back skips those nobody touched the page on.
		 */
		async mark(state: string) {
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- the current page's own address
			await goto(window.location.href, {
				replace: true,
				shallow: true,
				state: { moodleState: state } as App.PageState,
				persistState: true
			});
		},
		/**
		 * To the sign-in in this tab: the entry on screen named after its state, one added for it, which
		 * loads in a document of its own. Back pressed meanwhile, the page it went to loads instead.
		 */
		async leave(to: Departure) {
			const from = window.location.href;
			await this.mark(to.state);
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved with its query (`remoteLoginUrl`)
			if (window.location.href === from) await pushState(to.url, {});
			leaveDocument(to);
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
