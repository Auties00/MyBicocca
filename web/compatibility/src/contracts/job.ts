// outcome.json: how a job of the matrix ended, said by the job itself in an artifact of its own. GitHub's conclusion of a
// job says less: a job that lost a scenario on the way passes. None from a run's attempt is no verdict: the machine was
// lost, or none was found.
import { z } from 'zod';

/** The file's name in the job's results folder. */
export const OUTCOME_FILE = 'outcome.json';

/** How one screen configuration ended, what earlier waves told of it and was not run again among it. */
export const ScreenOutcome = z.discriminatedUnion('state', [
	/** Every scenario it had to run gave its result, and none failed. */
	z.object({ state: z.literal('passed'), ran: z.int().positive(), skipped: z.int().nonnegative() }),
	z.object({
		state: z.literal('failed'),
		/** Scenarios that ran, the failed ones among them. */
		ran: z.int().nonnegative(),
		/** Left out by themselves: the browser or device has not what they need. */
		skipped: z.int().nonnegative(),
		/** Failed, the ones that never ran among them (contracts/outcome.ts `NotRun`). */
		failed: z.int().nonnegative(),
		/** Of the failed, those the next wave runs on another machine (report/told.ts): no verdict yet, unless it was the last. */
		left: z.int().nonnegative(),
		/** Registered, and without a result at the end, whatever the others gave. */
		lost: z.array(z.string())
	}),
	/** Before its end: it left no report, or none that says it ended. */
	z.object({ state: z.literal('stopped'), why: z.enum(['no-report', 'unreadable', 'not-ended', 'interrupted']), ran: z.int().nonnegative(), skipped: z.int().nonnegative(), failed: z.int().nonnegative() })
]);
export type ScreenOutcome = z.infer<typeof ScreenOutcome>;

export const JobOutcome = z.object({
	version: z.literal(1),
	job: z.object({ target: z.string().min(1), part: z.object({ index: z.int().min(1), of: z.int().min(2) }).optional() }),
	/** The run it is of; absent on a developer's machine. */
	of: z.object({ run: z.string().regex(/^\d+$/), attempt: z.int().min(1) }).optional(),
	/** By screen configuration, in their order. */
	screens: z.array(ScreenOutcome).min(1)
});
export type JobOutcome = z.infer<typeof JobOutcome>;

/** The job's own state: passed only where every configuration did. */
export function stateOf({ screens }: Pick<JobOutcome, 'screens'>): ScreenOutcome['state'] {
	if (screens.some((one) => one.state === 'stopped')) return 'stopped';
	return screens.some((one) => one.state === 'failed') ? 'failed' : 'passed';
}
