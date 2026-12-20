// What a screen configuration leaves behind, for the job summary, the PR comment and the gate.
//
// The reporter (a node:test reporter) writes `ctrf.json` per configuration with npm `ctrf`: the
// device in `results.environment.extra`, each scenario's film position, screenshot and notes in its
// test's `extra`. Both extras are validated with zod when written and when read.
//
// While both engines run, `publish` also reads the old engine's `report.json` through an adapter
// (publish/legacy.ts) into the same rows; that adapter goes with the old suite.
import { z } from 'zod';
import { AndroidBrowser, DesktopBrowser, IosBrowser, OtherBrowser } from '../config/schema.ts';

/** `results.environment.extra` of a configuration's CTRF report. */
export const DeviceExtra = z.object({
	target: z.string(),
	platform: z.enum(['desktop', 'ios', 'android']),
	device: z.string(),
	browser: z.union([DesktopBrowser, OtherBrowser, AndroidBrowser, IosBrowser]),
	browserVersion: z.string(),
	/** The engine a browser is built on, when not its own (`Chromium 138`). */
	basedOn: z.string().optional(),
	/** Which suite produced the report, while both run. */
	suite: z.enum(['legacy', 'ts']),
	/** The system: `iOS 18.5`, `Android 15 (API 35)`, `Windows Server 2025`. */
	system: z.string(),
	screen: z.string(),
	started: z.number(),
	ended: z.number().optional(),
	/** Why the browser died, each time it did (each death failed a scenario; the run carried on). */
	died: z.array(z.string()).default([]),
	/** Popups answered over the page although setup should have prevented them. */
	unprevented: z.array(z.string()).default([]),
	/** The configuration's film, when it has one film (desktop, iOS). */
	film: z.string().optional()
});
export type DeviceExtra = z.infer<typeof DeviceExtra>;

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
	kind: z.enum(['product', 'infrastructure', 'unknown']).optional()
});
export type ScenarioExtra = z.infer<typeof ScenarioExtra>;
