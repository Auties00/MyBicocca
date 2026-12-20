// What every scenario of the suite runs with.
//
// src/cli/run.ts provisions the machine (browser install, emulator or simulator boot, policies) and
// then runs one child process per screen configuration: test files imported with isolation none are
// cached, so a configuration never shares a process with another. The child builds the context
// (target, screen, site, a `launch` for the device), calls `begin`, and runs the suite's test files
// in its own process with node:test (`isolation: 'none'`) and the report's reporter.
//
// Starting the browser is the suite's first scenario (suite/start.test.ts), so a browser that will
// not start is a failed scenario in a written report, and the rest are skipped with that reason.
//
// A scenario is a node:test test wrapped by `scenario`, which does for every one:
// - before: waits for any restart still running, then the site's and the device's `reset` (network,
//   fixture, clock, settings, orientation, keyboard, CPU, window, blank page), a film chapter, and any
//   popup still over the page answered;
// - after: exceptions the page threw or logged fail the scenario ("Exceptions: ...");
// - on failure: a screenshot, the page's trace and source, swallowed if they fail themselves;
// - when the browser died (DeviceDied, or `alive()` false after any failure): the scenario fails and
//   the device is restarted. The job has MAX_RESTARTS in all, across its screen configurations: the
//   parent passes the remaining count to each child (`restartsLeft`) and reads back what it used.
//   With none left, the remaining scenarios are skipped as "the browser keeps dying". A check is
//   never run twice.
// - on timeout: node:test gives up on a test without stopping its code. Each scenario therefore runs
//   with its own `device.lease()`; when `t.signal` fires, the lease is abandoned (every further call
//   through it throws), the browser is restarted (ending the old session, which counts against the
//   job's restarts), and the next scenario waits for that restart.
// Runtime skips and notes use node:test's own `t.skip(reason)` and `t.diagnostic(note)`; the
// reporter turns diagnostics into the report's notes.
import { test, type TestContext } from 'node:test';
import type { Screen, Target } from '../config/schema.ts';
import type { Device } from '../devices/device.ts';
import type { Site } from '../site/contract.ts';

export const MAX_RESTARTS = 3;

export interface Context {
	target: Target;
	/** The screen configuration this process runs; absent on desktop. */
	screen?: Screen;
	site: Site;
	/** Where this configuration's results go: CTRF, report.json, screenshots, films. */
	results: string;
	/** Starts the browser; called by suite/start.test.ts. */
	launch(): Promise<Device>;
	/** The browser the scenarios drive; set once launched. */
	device?: Device;
	/** The device evidence is taken from: `device`, or an installed app while a scenario uses one. */
	active?: Device;
	/** Why the remaining scenarios cannot run (the browser did not start, or keeps dying). */
	stopped?: string;
	/**
	 * Restarts the job still allows, across its configurations. The parent passes it in
	 * `MYBICOCCA_RESTARTS_LEFT`; the child writes what is left to `restarts-left` in its results.
	 */
	restartsLeft: number;
	/** A restart in progress, which the next scenario waits for. */
	restarting?: Promise<void>;
	/** Popups still answered over the page, named once at the end. */
	unprevented: Set<string>;
}

let current: Context | undefined;

export function begin(context: Context) {
	current = context;
}

export function context(): Context {
	if (!current) throw Error('The suite runs from src/cli/run.ts, which provisions its device');
	return current;
}

/** The launched device; throws when the browser never started. */
export function device(): Device {
	const c = context();
	if (!c.device) throw Error('The browser did not start');
	return c.device;
}

export interface ScenarioOptions {
	/** A reason to skip, decided before the run; runtime reasons use `t.skip`. */
	skip?: string | false;
	/** Longer than the default 10 minutes. */
	timeout?: number;
}

/** Installed by the report and device modules, so this file stays free of their details. */
export const hooks = {
	/** Before a scenario: film chapter, popups answered. */
	start: async (_name: string, _c: Context) => {},
	/** After a failed scenario: screenshot, trace, page source of `c.active ?? c.device`. */
	failed: async (_name: string, _error: unknown, _c: Context) => {},
	/** After every scenario: popups still answered, exceptions the page logged. */
	finished: async (_name: string, _c: Context) => {}
};

export function scenario(
	name: string,
	run: (t: TestContext, c: Context) => Promise<void>,
	options: ScenarioOptions = {}
) {
	void run;
	void name;
	void options;
	void test;
	throw Error('Written by the suite module, as described above');
}
