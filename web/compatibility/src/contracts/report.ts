// What a screen configuration leaves behind, for the job summary, the PR comment and the gate.
//
// The reporter (a node:test reporter) writes `ctrf.json` per configuration with npm `ctrf`: the
// device in `results.environment.extra`, each scenario's film position, screenshot and notes in its
// test's `extra`. Both extras are validated with zod when written and when read.
import { z } from 'zod';
import { DeviceInfo } from '../config/schema.ts';
import { ScenarioEvent, ScenarioOutcome } from './outcome.ts';

/** `results.environment.extra` of a configuration's CTRF report: the device, and how its run went. */
export const DeviceExtra = DeviceInfo.omit({ touch: true }).extend({
	target: z.string(),
	/** The app's builds the site served, by the id each was made with (`_app/version.json`): which app a run tested. */
	builds: z.object({ prod: z.string().optional(), demo: z.string().optional() }).optional(),
	started: z.number(),
	ended: z.number().optional(),
	/** The scenarios registered that have no result, once it ended: none, unless one was lost on the way. */
	lost: z.array(z.string()).optional(),
	/** Why the browser died, each time it did (each death failed a scenario; the run carried on). */
	died: z.array(z.string()).default([]),
	/** Popups answered over the page although setup should have prevented them. */
	unprevented: z.array(z.string()).default([]),
	/** The configuration's film, when it has one film (desktop, iOS). */
	film: z.string().optional(),
	/**
	 * The same failure of the browser's side in a row that ended the configuration's remaining
	 * scenarios (suite/context.ts `noteCascade`): each of them failed "Not run", and this says why first.
	 */
	cascade: z.object({ said: z.string(), first: z.string(), ended: z.string(), count: z.number() }).optional()
});
export type DeviceExtra = z.infer<typeof DeviceExtra>;

/**
 * The `rawStatus` of a scenario the job's stop cut short, its `status` being `other`: neither passed nor failed. Older
 * reports kept a test cancelled with its parent as `other` too, without this word.
 */
export const INTERRUPTED = 'interrupted';

/** `extra` of each test (scenario) in the CTRF report. */
export const ScenarioExtra = z.object({
	/** Milliseconds into the configuration's film (or into its own film, per scenario on Android). */
	filmAt: z.number().optional(),
	/** The scenario's own film, when films are per scenario. */
	film: z.string().optional(),
	screenshot: z.string().optional(),
	/** `t.diagnostic` notes: axe contrast findings, measured bars, popups answered. */
	notes: z.array(z.string()).default([]),
	/** What kind of failure: the product, the infrastructure (lost runner, GPU, adb), or unknown. */
	kind: z.enum(['product', 'infrastructure', 'unknown']).optional(),
	/** How it ended. Absent in the reports of runs before it was kept: there the test's status and words say it. */
	outcome: ScenarioOutcome.optional(),
	events: z.array(ScenarioEvent).optional(),
	/** The device was lost, or the job's time was up, before it gave a verdict: the next wave runs it (told.ts). */
	left: z.literal(true).optional()
});
export type ScenarioExtra = z.infer<typeof ScenarioExtra>;
