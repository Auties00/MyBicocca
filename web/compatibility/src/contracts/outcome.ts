// How a scenario ended, as data: in the report beside its words (contracts/report.ts `ScenarioExtra`). The words are for
// people, made here or where they are shown; what a program asks, it asks of this. A new way to end is a new member, and
// the compiler then names every place that must say something about it.
import { z } from 'zod';
import { SIDES, SuiteError } from '../core/errors.ts';

/** One thing a check found wrong in the app. */
export const Finding = z.object({
	says: z.string(),
	/** The check's own name for what is wrong (axe's rule, `overflow`, `exception`), where it has one. */
	rule: z.string().optional(),
	/** Where in the app, and on which control. */
	route: z.string().optional(),
	css: z.string().optional(),
	/** The machine under the check failed it, not the app (core/errors.ts `machineFailed`). */
	machine: z.literal(true).optional()
});
export type Finding = z.infer<typeof Finding>;

export const Failure = z.object({
	/** Whose failure it is, as far as is known (core/errors.ts `sideOf`). */
	side: z.enum(SIDES),
	/** The error's class: its `code` where the suite threw it on purpose. */
	code: z.string(),
	/** What it and its causes say. */
	says: z.string(),
	/** The browser died or was started again after it. */
	died: z.boolean(),
	/** What its checks had found, each apart. Empty where it failed on one thing, which `says` tells. */
	findings: z.array(Finding),
	/** What ended it besides them, where something did: a step that failed, the browser gone, its time run out. */
	endedBy: z.string().optional()
});
export type Failure = z.infer<typeof Failure>;

/** Why a scenario never ran. It fails its job all the same: a run that stopped never looks like skips. */
export const NotRun = z.discriminatedUnion('why', [
	z.object({ why: z.literal('deadline'), at: z.iso.datetime() }),
	z.object({ why: z.literal('no-browser'), says: z.string() }),
	z.object({ why: z.literal('restarts-spent'), says: z.string() }),
	z.object({ why: z.literal('restart-failed'), says: z.string() }),
	/** The same failure of the browser's side in a row, once more after a restart for it (suite/context.ts `noteCascade`). */
	z.object({ why: z.literal('cascade'), count: z.int(), first: z.string(), ended: z.string(), said: z.string() })
]);
export type NotRun = z.infer<typeof NotRun>;

/** What a scenario that never ran says, and the report's first line where that took all that were left. */
export function notRunLine(cause: NotRun): string {
	switch (cause.why) {
		case 'deadline':
			return `Not run: the job's time ran out at ${cause.at} (MYBICOCCA_DEADLINE), before this scenario`;
		case 'no-browser':
		case 'restarts-spent':
		case 'restart-failed':
			return `Not run: ${cause.says}`;
		case 'cascade':
			return `Not run: the same failure of the browser's side failed ${cause.count} scenarios in a row, from "${cause.first}" to "${cause.ended}", the last after a restart for it: ${cause.said}`;
	}
}

/** Thrown in place of a scenario that cannot run. */
export class NeverRan extends SuiteError {
	readonly code = 'not-run';
	readonly because: NotRun;
	constructor(because: NotRun) {
		super(notRunLine(because));
		this.because = because;
	}
}

export const ScenarioOutcome = z.discriminatedUnion('state', [
	z.object({ state: z.literal('passed') }),
	z.object({ state: z.literal('failed'), failure: Failure }),
	/** Red as config/known.ts expects, in a pull request's run only. */
	z.object({ state: z.literal('known'), failure: Failure, until: z.iso.date(), reason: z.string(), run: z.string() }),
	z.object({ state: z.literal('not-run'), cause: NotRun }),
	/** The job's stop cut it short: neither passed nor failed. */
	z.object({ state: z.literal('interrupted') }),
	/** This browser or device has not what the scenario needs. */
	z.object({ state: z.literal('skipped'), lacks: z.string() })
]);
export type ScenarioOutcome = z.infer<typeof ScenarioOutcome>;

/** What the device or the suite did once more during a scenario, which a person should hear of although it may have passed. */
export const ScenarioEvent = z.discriminatedUnion('event', [
	/** Typed text the page had whole only so long after it was typed (iOS). */
	z.object({ event: z.literal('late-word'), ms: z.number().nonnegative() }),
	z.object({
		event: z.literal('pressed-again'),
		/**
		 * `moved`: its click reached something else, or its place was taken. `lost-finger`: the simulator lost the finger's
		 * lift. `lost-click`: Safari gave no click. `menu`: a menu of the system's did not take it.
		 */
		why: z.enum(['moved', 'lost-finger', 'lost-click', 'menu'])
	}),
	/** The simulator stood still, and the scenario ran once more (suite/context.ts `ranAgainFor`). */
	z.object({ event: z.literal('ran-again'), stillFor: z.number().nonnegative() })
]);
export type ScenarioEvent = z.infer<typeof ScenarioEvent>;

/** What a scenario tells the report besides its error: written while it runs (suite/context.ts), read when it has ended. */
export interface Told {
	events: ScenarioEvent[];
	findings: Finding[];
	/** What ended it besides them (`Failure.endedBy`), as it was thrown. */
	endedBy?: unknown;
	/** The known red (config/known.ts) that covers its failure. */
	known?: { until: string; reason: string; run: string };
}
