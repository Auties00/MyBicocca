import { MOODLE_ERROR_QUERY, MOODLE_RESUME_QUERY } from './moodleSignInProtocol.ts';
import type { OnboardingStep } from './onboarding.svelte.ts';

/** The query parameter that names the step on screen, so each step has its own address. */
export const STEP_PARAM = 'step';
/** The query parameter that names the year on screen, on the steps that go through the years. */
export const YEAR_PARAM = 'year';

/**
 * The page's own address with the step and year set, or the year dropped, and without what an
 * E-Learning sign-in brought back (read once, on loading); other parameters stay.
 */
export function stepHref(href: string, step: OnboardingStep, year: string | undefined): URL {
	const url = new URL(href);
	url.searchParams.set(STEP_PARAM, step);
	if (year === undefined) url.searchParams.delete(YEAR_PARAM);
	else url.searchParams.set(YEAR_PARAM, year);
	url.searchParams.delete(MOODLE_RESUME_QUERY);
	url.searchParams.delete(MOODLE_ERROR_QUERY);
	return url;
}
