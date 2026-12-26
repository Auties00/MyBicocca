import { untrack } from 'svelte';
import type { OnboardingController } from './onboarding.svelte.ts';

/** What a step shows: another step, stage of a step or course year is another screen. */
export interface StepScreen {
	step: string;
	stage?: string;
	/** Undefined on a step without years, and while they load. */
	year?: number;
}

type Flow = Pick<
	OnboardingController,
	'step' | 'themeStage' | 'protectionStage' | 'shownCourseYear' | 'shownElearningYear'
>;

/** The step the onboarding shows. The courses load during earlier steps: their year counts on theirs only. */
export function stepScreen(flow: Flow): StepScreen {
	const { step } = flow;
	switch (step) {
		case 'theme':
			return { step, stage: flow.themeStage };
		case 'protection':
			return { step, stage: flow.protectionStage };
		case 'courses':
			return { step, year: flow.shownCourseYear() };
		case 'elearning_courses':
			return { step, year: flow.shownElearningYear() };
		default:
			return { step };
	}
}

/**
 * Starts each new screen at its top, one gone back to as well. The steps share the page and `areas`,
 * the columns of it that scroll, so a screen would open as far down as the one before it was left.
 * Runs once the new screen is laid out and before it is drawn. Called while a component initialises.
 */
export function startAtTop(screen: () => StepScreen, areas: () => Iterable<Element>): void {
	let shown = untrack(screen);
	$effect(() => {
		const next = screen();
		const before = shown;
		shown = next;
		/* The years coming in fill the screen that waited for them. */
		const sameYear = next.year === before.year || before.year === undefined;
		if (next.step === before.step && next.stage === before.stage && sameYear) return;
		untrack(() => {
			for (const area of [window, ...areas()]) area.scrollTo({ top: 0, behavior: 'instant' });
		});
	});
}
