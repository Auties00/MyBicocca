// What a job's scenarios run with, and what has become of it so far (context.ts).
import type { Known } from '../config/known.ts';
import type { Screen, Target } from '../config/schema.ts';
import type { NotRun, Told } from '../contracts/outcome.ts';
import type { Device } from '../devices/device.ts';
import type { Site } from '../site/contract.ts';

export interface Context {
	target: Target;
	/** The screen configuration this process runs; absent on desktop. */
	screen?: Screen;
	site: Site;
	/** Where this configuration's results go: CTRF, report.json, screenshots, films. */
	results: string;
	/** The known reds (config/known.ts); given by the tests only, which must not depend on the list's own. */
	known?: readonly Known[];
	/** Starts the browser; called by suite/areas/start.ts. */
	launch(): Promise<Device>;
	/** The browser the scenarios drive; set once launched. */
	device?: Device;
	/** The device evidence is taken from: `device`, or an installed app while a scenario uses one. */
	active?: Device;
	/** Why the remaining scenarios cannot run (the browser did not start, or keeps dying). */
	stopped?: Extract<NotRun, { says: string }>;
	/** Once the device was lost for good, or the job's time was up: the scenarios left to the next wave's (report/told.ts). */
	left?: Set<string>;
	/** The scenarios an earlier wave gave a verdict on: not run again. */
	told?: ReadonlySet<string>;
	/**
	 * Restarts the job still allows, across its configurations. The parent passes it in
	 * `MYBICOCCA_RESTARTS_LEFT`; the child writes what is left to `restarts-left` in its results.
	 */
	restartsLeft: number;
	/** A restart in progress, which the next scenario waits for. */
	restarting?: Promise<void>;
	/** Scenarios run once more in this job because the simulator stood still (`ranAgainFor`). */
	ranAgain?: number;
	/** Popups still answered over the page, named once at the end. */
	unprevented: Set<string>;
	/** The same failure of the browser's side in a row (`cascade`); once it ended the rest, what did. */
	cascade?: Cascade;
	/** By scenario: what the report has of it as data, beside its words. */
	tells?: Map<string, Told>;
}

/**
 * The same failure of the device side in consecutive scenarios: one the device side declares its own
 * where it throws it (devices/device.ts `DeviceFault`: Safari's menus, settings, provisioning,
 * windowing, native lookups), or a session or runner lost (report/kind.ts INFRASTRUCTURE, thrown in
 * the device layer or a driver). Nothing else counts: not a failed check of the app (overflow, audit,
 * contrast, a missing text, a picture), however many pages in a row have it, each page a finding of
 * its own; nor what the device layer reports about the page (a control it cannot scroll into view, a
 * page that does not answer). One such failure left over the browser failed hundreds of scenarios after
 * it (CI run 51320866412: 534 on "Safari's page menu shows no Page Zoom" on iOS 15.5).
 */
export interface Cascade {
	/** The failure, its numbers and quoted words taken out: what makes two of them the same. */
	cause: string;
	/** Its message as the first scenario had it. */
	said: string;
	first: string;
	count: number;
	/** The browser was restarted for it, once. */
	restarted: boolean;
	/** The scenario it failed again in after the restart: every scenario after it is not run, and fails. */
	ended?: string;
}

/** The context as a scenario sees it: `device` is the scenario's own lease. */
export type Running = Context & { device: Device };
