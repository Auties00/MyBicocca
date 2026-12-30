// What every scenario of the suite runs with.
//
// src/cli/run.ts provisions the machine (browser install, emulator or simulator boot, policies) and
// then runs one child process per screen configuration: test files imported with isolation none are
// cached, so a configuration never shares a process with another. The child builds the context
// (target, screen, site, a `launch` for the device), calls `begin`, and runs the suite's test files
// in its own process with node:test (`isolation: 'none'`) and the report's reporter.
//
// Starting the browser is the suite's first scenario (suite/areas/start.ts), so a browser that will
// not start is a failed scenario in a written report, and the rest fail as "Not run" with that reason.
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
//   A restart that fails is tried again while the job has one left. With none left, the remaining scenarios fail as "Not run", with the
//   reason: a run that stopped never looks like skips. The next wave runs those, and the one whose restart
//   failed, on another machine (report/told.ts); after the last wave they stay failures. A check that gave a verdict is never run
//   twice; one whose iOS simulator stood still gave none, and runs once more (`ranAgainFor`).
// - on timeout: node:test gives up on a test without stopping its code. Each scenario therefore runs
//   with its own `device.lease()`; when `t.signal` fires, the lease is abandoned (every further call
//   through it throws), the browser is restarted (ending the old session, which counts against the
//   job's restarts), and the next scenario waits for that restart.
// Runtime skips and notes use node:test's own `t.skip(reason)` and `t.diagnostic(note)`; the
// reporter turns diagnostics into the report's notes.
//
// How this file does it, where the description above leaves room:
// - A scenario's own time limit (DEFAULT_TIMEOUT unless it asks for more) starts once the restart it waited
//   for is over: waiting for an emulator to reboot is not the scenario's time. node:test is given that
//   limit plus the longest wait as its own, as a backstop. Either limit running out, or node:test
//   cancelling the test (`t.signal`), gives the scenario up as described: lease abandoned, evidence
//   taken through the device itself, browser restarted.
// - `skip(reason)` (a thrown Skip), and `Unsupported` from a device (a setting, mode or position it
//   cannot take), end the scenario there as skipped with `t.skip(reason)`, never as passed.
// - What a scenario changes that no reset restores (an app preference the suite stored, a bar it
//   moved) is registered with `undo(...)` and put back when it ends, with the device itself; after the
//   restart when the browser is restarted.
// - A scenario given up may still be running: from then on its context drops its writes and its site
//   refuses its calls, so it cannot change the network, fixture, clock or active device of the next.
//   The evidence of a failure is taken before `active` is cleared.
// - `MYBICOCCA_ONLY` (a regular expression) keeps only the scenarios whose names it matches; starting
//   the browser always runs.
// - The areas (suite/areas/) define their scenarios inside `area(...)`; imported without a context,
//   they define nothing.
// - Scenarios get the context with `device` set to their lease.
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { Env } from '../config/env.ts';
import { countsKnown, covers, type Known, KNOWN_RED, knownFor, knownLine } from '../config/known.ts';
import type { Screen, Target } from '../config/schema.ts';
import { find, machineWork, SuiteError } from '../core/errors.ts';
import { type Finding, NeverRan, type NotRun, type Told } from '../contracts/outcome.ts';
import { Abandoned, DeviceDied, SimulatorStill, Unsupported, isDeviceFault, type Device, type DeviceInfo } from '../devices/device.ts';
import { firstLine, messageOf } from '../errors.ts';
import { INFRASTRUCTURE, fromMachinery } from '../report/kind.ts';
import { SetupStopped, markStopped } from '../setup/steadily.ts';
import { within } from '../time.ts';
import { callerLocation, remember } from './locations.ts';
import { pageErrors } from './pageErrors.ts';
import { askedSite, siteNote } from './siteAsked.ts';
import { imageChromeBelow } from '../config/android.ts';
import type { Site } from '../site/contract.ts';

export const MAX_RESTARTS = 3;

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

/** What is told of a scenario so far. */
function telling(c: Context, name: string): Told {
	c.tells ??= new Map();
	const told = c.tells.get(name) ?? { events: [], findings: [] };
	c.tells.set(name, told);
	return told;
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

/** In a row, the same device-side failure that restarts the browser; once more after that ends the rest. */
export const CASCADE = 5;

/** A failure with its numbers and quoted words taken out, so that the same one in two scenarios compares equal. */
export function causeOf(message: string): string {
	return message
		.replace(/"[^"]*"|“[^”]*”|'[^']*'/g, '"…"')
		.replace(/\d+(\.\d+)?/g, 'N')
		.slice(0, 300);
}

/** Whether a failure is the device side's own (`Cascade`): declared so, or a lost session or runner. */
export function deviceFault(error: unknown): boolean {
	if (isDeviceFault(error)) return true;
	if (!fromMachinery(error)) return false;
	const said: string[] = [];
	for (let e: unknown = error, depth = 0; e instanceof Error && depth < 6; e = e.cause, depth++) said.push(e.message);
	return INFRASTRUCTURE.some((sign) => sign.test(said.join('\n')));
}

/**
 * The cascade after a scenario: `error` when it failed (what threw is the scenario's failure),
 * undefined when it passed. Returns whether the browser is to be restarted for it now.
 */
export function noteCascade(c: Pick<Context, 'cascade'>, name: string, error: unknown): boolean {
	if (c.cascade?.ended) return false;
	if (error === undefined || !deviceFault(error)) {
		c.cascade = undefined;
		return false;
	}
	const said = firstLine(error);
	const cause = causeOf(said);
	if (c.cascade?.cause !== cause) c.cascade = { cause, said, first: name, count: 0, restarted: false };
	const cascade = c.cascade;
	cascade.count++;
	if (cascade.restarted) {
		cascade.ended = name;
		return false;
	}
	if (cascade.count < CASCADE) return false;
	cascade.restarted = true;
	return true;
}

/** Why the scenarios after a cascade are not run, once one ended the rest. */
export const cascadeEnd = ({ ended, count, first, said }: Cascade): Extract<NotRun, { why: 'cascade' }> | undefined =>
	ended === undefined ? undefined : { why: 'cascade', count, first, ended, said };

/** The context as a scenario sees it: `device` is the scenario's own lease. */
export type Running = Context & { device: Device };

let current: Context | undefined;

export function begin(context: Context) {
	current = context;
	dealt = 0;
	lasts = [];
}

/** The scenarios kept back to run last (`ScenarioOptions.last`): registered once every area has defined its own. */
let lasts: (() => void)[] = [];
export function registerLast() {
	const kept = lasts;
	lasts = [];
	for (const register of kept) register();
}

/** The context, or nothing outside a run (a unit test driving steps on a fake device). */
export function maybeContext(): Context | undefined {
	return current;
}

export function context(): Context {
	if (!current) throw Error('The suite runs from src/cli/run.ts, which provisions its device');
	return current;
}

/** The scenario running now: what puts back what it changed in the app, what its checks found, and how it says a note. */
type Restore = (d: Device, site: Site) => Promise<void>;
interface ScenarioScope {
	undo: Restore[];
	/** What its checks found and is not told yet (problems.ts). */
	found: Kept[];
	/** Why the scenario ends as skipped if nothing else of it fails (`endAsSkipped`). */
	skipped?: string;
	/** Puts a line in the scenario's notes, which the report shows. */
	note: (line: string) => void;
}
const scenarioScope = new AsyncLocalStorage<ScenarioScope>();

/** What a scenario's checks found, until it is told (problems.ts `Problems`). */
export interface Kept {
	/** What stands between two of them. */
	readonly between: string;
	/** What nobody has told yet; told now. */
	untold(): Finding[];
}

/** Whatever ends the scenario running now, what is kept there is told with it (`withFound`). */
export function keepFound(kept: Kept): void {
	scenarioScope.getStore()?.found.push(kept);
}

/** What an error tells: what the scenario's checks had found, and what ended it besides, if anything did. */
export const foundIn = new WeakMap<object, Pick<Told, 'findings' | 'endedBy'>>();

/** The failures that say more than what ended the scenario (`withFound`). */
const foundToo = new WeakSet<object>();

/**
 * What ended a scenario, after what its checks had found until then; as it came where they had found nothing.
 * A dead browser stays one, and a scenario given up too.
 */
function withFound(error: unknown, found: readonly Kept[]): Error {
	const left = found.flatMap((kept) => kept.untold());
	if (!left.length) return error instanceof Error ? error : Error(messageOf(error), { cause: error });
	const text = [...left.map((one) => one.says), messageOf(error)].join(found[0].between);
	const Same = isDeath(error) ? DeviceDied : error instanceof GivenUp ? GivenUp : Error;
	const both = new Same(text, { cause: error });
	foundToo.add(both);
	const own = error instanceof Error ? foundIn.get(error) : undefined;
	// A skip after them ended it as well, and is nobody's failure.
	const endedBy = error instanceof Skip || error instanceof Unsupported ? undefined : error;
	foundIn.set(both, { findings: [...left, ...(own?.findings ?? [])], endedBy: own ? own.endedBy : endedBy });
	return both;
}

/** A note in the report for the scenario running now (`t.diagnostic`); none outside one. */
export function noteInReport(line: string): void {
	scenarioScope.getStore()?.note(line);
}

export interface ScenarioOptions {
	/** A reason to skip, decided before the run; runtime reasons use `t.skip`. */
	skip?: string | false;
	/** Longer than DEFAULT_TIMEOUT. */
	timeout?: number;
	/** Asks about the job's own machine, not about the app: every part of a target runs it. */
	eachPart?: boolean;
	/**
	 * The targets where the scenario runs as the last of the target, after every other: one that can take
	 * the whole device with it there, so that a loss costs it alone. In parts, it is the last part's last;
	 * it counts as it ends.
	 */
	last?: (target: Target) => boolean;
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

/** The file in a configuration's results that says how many restarts the job has left. */
export const RESTARTS_FILE = 'restarts-left';
/** A scenario's own limit unless it asks for more. */
// Above the longest single wait a device may make (a cold Safari start: 600 s), so that wait ends in
// its own error rather than the scenario's limit.
export const DEFAULT_TIMEOUT = 15 * 60_000;
/** The longest a restart may take (an emulator or simulator rebooted, its browser provisioned again), every try of it together. */
export const RESTART_TIMEOUT = 20 * 60_000;
/** The longest the browser may take to start (a cold simulator and WDA: several minutes). */
export const LAUNCH_TIMEOUT = 30 * 60_000;
/** The longest a hook (evidence, popups) or a liveness check may hold a scenario. */
const HOOK_TIMEOUT = 3 * 60_000;
const ALIVE_TIMEOUT = 60_000;

/** Thrown by `skip`: the scenario ends as skipped with this reason. */
export class Skip extends SuiteError {
	readonly code = 'skip';
}

/**
 * Lets the scenario run to its end, with every check after its steps, and end as skipped if none fails.
 * `skip` would leave those checks out.
 */
export function endAsSkipped(reason: string): void {
	const scope = scenarioScope.getStore();
	if (scope) scope.skipped = reason;
}

/** Ends the scenario here as skipped: the device lacks what it needs. Never a pass. */
export function skip(reason: string): never {
	throw new Skip(reason);
}

/**
 * Registers what puts back something the scenario changed that no reset restores (an app preference
 * the suite stored, a bar it moved). It runs when the scenario ends, however it ends, with the device
 * and site themselves (the lease of a scenario given up no longer answers), after the restart when the
 * browser is restarted; a failure there is noted, not thrown.
 */
export function undo(restore: Restore) {
	const scenario = scenarioScope.getStore();
	if (!scenario) throw Error('undo() is called from inside a scenario');
	scenario.undo.push(restore);
}

/** A scenario given up: its own limit ran out, or node:test cancelled it. */
export class GivenUp extends SuiteError {
	readonly code = 'given-up';
}

/** Whether the error, or one of its causes, says the browser or its driver stopped answering. */
export const isDeath = (error: unknown): boolean => find(error, DeviceDied) !== undefined;

/**
 * Whether Firefox on a desktop never answered the suite's own deletion of the app's database (page/state.ts
 * `forget`). From then on it answers none until it is started again: one such deletion failed 374 scenarios of
 * ubuntu-24.04-firefox (CI run 53017330283). The app itself deletes no database, only records in it.
 */
export const deletionUnanswered = (error: unknown, { platform, browser }: Pick<DeviceInfo, 'platform' | 'browser'>) =>
	platform === 'desktop' && browser === 'firefox' && /^window\.__ci\.forget did not answer in \d+ ms$/.test(messageOf(error));

/** The most scenarios of one job that run once more because the simulator stood still. */
export const RAN_AGAIN_MAX = 3;

/**
 * Whether a failed attempt at a scenario runs once more: a check that gave a verdict never runs twice,
 * and one whose iOS simulator stood still (devices/ios/touchBound.ts: a touch XCTest gave no answer to,
 * and the simulator's own screenshot none either) gave none. Only that fault, only on iOS, once per
 * scenario and RAN_AGAIN_MAX times per job; a second stall in the same scenario, or one more in the
 * job, fails it, named (`refused`). Everything else, a slow or hanging page, a browser or WebDriverAgent
 * that hung while the simulator answered, a scenario over its time, stays the failure it is (undefined).
 * With `found` its checks had found something before the stall: a verdict, which a second run could hide.
 */
export function ranAgainFor(error: unknown, kind: Target['kind'], attempt: number, ranAgain: number, found = false): { stillFor: number } | { refused: string } | undefined {
	if (kind !== 'ios') return undefined;
	// By its class alone, never by its words.
	const still = find(error, SimulatorStill);
	if (!still) return undefined;
	if (found) return { refused: 'The simulator stood still after the scenario had found something: not run again' };
	if (attempt > 1) return { refused: 'The simulator stood still again in the scenario run once more for it: not run again' };
	if (ranAgain >= RAN_AGAIN_MAX) return { refused: `The simulator stood still in a ${ordinal(ranAgain + 1)} scenario of this job: only ${RAN_AGAIN_MAX} run once more` };
	return { stillFor: still.stillFor };
}

const ordinal = (n: number) => (['first', 'second', 'third', 'fourth', 'fifth'][n - 1] ?? `${n}th`);

/** Runs a hook so that nothing it does, or how long it takes, reaches the scenario. */
async function quietly(hook: () => Promise<void>, what: string) {
	try {
		await within(hook, HOOK_TIMEOUT, what);
	} catch (error) {
		process.stderr.write(`The ${what} hook failed: ${firstLine(error)}\n`);
	}
}

/** Writes what is left of the job's restarts where the parent reads it. */
export function saveRestarts(c: Context) {
	try {
		mkdirSync(c.results, { recursive: true });
		writeFileSync(join(c.results, RESTARTS_FILE), String(c.restartsLeft));
	} catch (error) {
		process.stderr.write(`${RESTARTS_FILE} could not be written: ${firstLine(error)}\n`);
	}
}

/**
 * Restarts the browser after the scenario `name`, which it failed in, charged to the job's restarts; the next
 * scenario waits for it. One that fails is tried again, charged like it, while there is one left and `limit` is
 * not over: iPadOS 26.5 had ended Safari again as the restart put its windows back, and 298 scenarios were not run
 * (ios-26.5-tablet-1-part1, CI run 52878852159). With none left the remaining scenarios fail as "Not run".
 * `found`: the scenario had found something before. That was a verdict, which a second run in the next wave could hide.
 */
export function restart(c: Context, name: string, reason: string, then: Restore[] = [], { limit = RESTART_TIMEOUT, found = false } = {}): Promise<void> {
	const why = `${name}: ${reason}`;
	const device = c.device;
	if (!device) return Promise.resolve();
	if (c.restartsLeft <= 0) {
		c.left ??= new Set();
		c.stopped ??= { why: 'restarts-spent', says: `The browser keeps dying: no restart is left of the job's ${MAX_RESTARTS} (last: ${why})` };
		return Promise.resolve();
	}
	const end = Date.now() + limit;
	const tries = async (): Promise<void> => {
		c.restartsLeft--;
		saveRestarts(c);
		try {
			await device.restart();
		} catch (error) {
			if (c.restartsLeft <= 0 || Date.now() >= end) throw error;
			console.log(`::warning title=Restart tried again::${c.target.id}: the browser did not restart after ${why}: ${firstLine(error)}`);
			await tries();
		}
	};
	const restarting: Promise<void> = within(tries, limit, 'The restart')
		.then(async () => {
			for (const restore of then) await quietly(() => restore(device, c.site), 'undo');
		})
		.catch((error: unknown) => {
			c.left ??= new Set(found ? [] : [name]);
			c.stopped ??= { why: 'restart-failed', says: `The browser could not be restarted after ${why}: ${firstLine(error)}` };
		})
		.finally(() => {
			if (c.restarting === restarting) c.restarting = undefined;
		});
	c.restarting = restarting;
	return restarting;
}

/** Defines an area's scenarios, with the configuration's context; without one, nothing runs. */
export function area(define: (c: Context) => void) {
	if (current) define(current);
}

/** The job's deadline (`MYBICOCCA_DEADLINE`) in ms, if it has one. */
export function jobDeadline(env: NodeJS.ProcessEnv = process.env): number | undefined {
	const at = Env.parse(env).MYBICOCCA_DEADLINE;
	return at === undefined ? undefined : Date.parse(at);
}

/**
 * Whether the `n`-th scenario (from 0, in the order the areas define them) is one of the part's: dealt
 * out in turn, so every part has some of each area (config/parts.ts). In the order they have in one job:
 * what a scenario needs to be the first for (network.ts) is so in its part as well.
 */
export const partHas = (n: number, part?: { index: number; of: number }) => !part || n % part.of === part.index - 1;
let dealt = 0;

/** The scenarios `MYBICOCCA_ONLY` keeps (all when unset), read once through the validated environment. */
let only: RegExp | null | undefined;
function wanted(name: string): boolean {
	if (only === undefined) {
		const pattern = Env.parse(process.env).MYBICOCCA_ONLY;
		only = pattern ? new RegExp(pattern) : null;
	}
	return !only || only.test(name);
}

/**
 * The context as one scenario sees it: its lease as the device, everything else the configuration's.
 * Once the scenario is given up (`live()` false), whatever of it still runs can change neither the
 * site (network, fixture, clock...) nor the context: its writes are dropped and the site's methods throw.
 */
function view(c: Context, lease: Device, live: () => boolean): Running {
	const site = new Proxy(c.site, {
		get(target, key) {
			const value = Reflect.get(target, key, target);
			if (typeof value !== 'function') return value;
			return (...args: unknown[]) => {
				if (!live()) throw Error('This scenario was given up: it no longer reaches the site');
				return (value as (...a: unknown[]) => unknown).apply(target, args);
			};
		},
		set: (target, key, value) => (live() ? Reflect.set(target, key, value, target) : true)
	});
	return new Proxy(c, {
		get: (target, key, receiver) => (key === 'device' ? lease : key === 'site' ? site : Reflect.get(target, key, receiver)),
		set: (target, key, value, receiver) => (key === 'device' || key === 'site' ? false : live() ? Reflect.set(target, key, value, receiver) : true)
	}) as Running;
}

/**
 * The suite's first scenario: starts the browser. When it fails, every later scenario fails as "Not
 * run" with the reason. Not filtered by MYBICOCCA_ONLY. A start that fails is tried once more, before any
 * scenario has run, and the first failure is said: one failed session start or screenshot lost whole
 * targets (CI run 51320866412: iOS 27.0 phones 1 and 3, WebDriver's socket at the session's start;
 * iPadOS 26.5, a screenshot), and nothing was tested yet to repeat. Not when provisioning failed:
 * run.ts tries that once more itself.
 */
export function start(name = 'the browser starts') {
	const c = current;
	if (!c) return;
	remember(name, callerLocation());
	test(name, { timeout: LAUNCH_TIMEOUT * 2 + HOOK_TIMEOUT * 3 }, async (t) => {
		if (c.device) return t.skip('The browser is already started');
		const once = async () => {
			let late = false;
			const launching = machineWork(() => c.launch());
			// A start that comes in after the limit is not left running.
			launching.then((d) => (late ? d.close().catch(() => {}) : undefined)).catch(() => {});
			try {
				return await within(() => launching, LAUNCH_TIMEOUT, 'Starting the browser');
			} catch (error) {
				late = true;
				throw error;
			}
		};
		try {
			c.device = await once().catch(async (error: unknown) => {
				if (/^Provisioning failed/.test(firstLine(error))) throw error;
				const said = `The browser did not start, and was started once more: ${firstLine(error)}`;
				t.diagnostic(said);
				if (process.env.CI === 'true') console.log(`::warning title=${c.target.id} started on its second try::${firstLine(error)}`);
				else console.warn(said);
				return once();
			});
		} catch (failure) {
			// The device was gone before the app was opened: the next wave runs the target on another machine.
			const error = deviceFault(failure) ? new SetupStopped(messageOf(failure)) : failure;
			if (error instanceof SetupStopped) {
				markStopped(error);
				c.left = new Set([name]);
			}
			c.stopped = { why: 'no-browser', says: `The browser did not start: ${firstLine(error)}` };
			await quietly(() => hooks.start(name, c), 'start');
			await quietly(() => hooks.failed(name, error, c), 'failed');
			await quietly(() => hooks.finished(name, c), 'finished');
			throw error;
		}
		await quietly(() => hooks.start(name, c), 'start');
		const info = c.device.info;
		t.diagnostic(
			`${info.browser} ${info.browserVersion}${info.basedOn ? ` (${info.basedOn})` : ''} on ${info.system}, ${info.device}: ${info.screen}`
		);
		t.diagnostic(`The app: production ${c.site.versions.prod ?? 'with no version'}, demo ${c.site.versions.demo ?? 'with no version'}`);
		for (const note of c.device.startNotes?.() ?? []) t.diagnostic(note);
		// The browser runs, with something over it: said and failed here, and the scenarios after it still
		// run, each to fail or pass by itself.
		const hidden = c.device.notShown?.();
		if (hidden) await quietly(() => hooks.failed(name, Error(hidden), c), 'failed');
		await quietly(() => hooks.finished(name, c), 'finished');
		if (hidden) throw Error(hidden);
	});
}

export function scenario(
	name: string,
	run: (t: TestContext, c: Running) => Promise<void>,
	options: ScenarioOptions = {}
) {
	const c = current;
	if (!c) return;
	if (!wanted(name)) return;
	// Kept back to run last: in the target's last part, and dealt no turn, so that every other scenario keeps its part.
	const last = options.last?.(c.target) ?? false;
	if (!options.eachPart && !(last ? !c.target.part || c.target.part.index === c.target.part.of : partHas(dealt++, c.target.part))) return;
	if (c.told?.has(name)) return;
	const context: Context = c;
	remember(name, callerLocation());
	const limit = options.timeout ?? DEFAULT_TIMEOUT;
	const testOptions = {
		// The backstop: the scenario's own limit starts after any restart it waits for.
		timeout: RESTART_TIMEOUT + limit + HOOK_TIMEOUT * 4,
		...(options.skip ? { skip: options.skip } : {})
	};
	// In a pull request's run, a known red of this target's scenario (config/known.ts): its failure, and only that, is reported as known
	// and fails no job; passing, it is said, for its entry to go.
	const known = countsKnown(process.env) ? knownFor(c.target, name, c.known) : [];
	/** What the page threw during a failure a known red may cover (`once`), by that failure. */
	const appThrew = new WeakMap<object, string[]>();
	const register = () => void test(name, testOptions, async (t) => {
		try {
			await attempts(t);
		} catch (error) {
			// What was found together with something else that ended the scenario is no known red: that something is not known.
			const entry = !(error instanceof DeviceDied || (error instanceof Error && foundToo.has(error))) ? known.find((k) => covers(k, error)) : undefined;
			// A known red never hides a fault of the app's own: what the page threw meanwhile keeps it red.
			const thrown = entry && error instanceof Error ? appThrew.get(error) : undefined;
			if (entry && thrown?.length) {
				t.diagnostic(`Not taken as known (${knownLine(entry)}): the page also threw`);
				const told = telling(c, name);
				if (!told.findings.length) told.endedBy = error;
				told.findings.push(...thrown.map((says) => ({ rule: 'exception', says })));
				throw Error(`${messageOf(error)} | Exceptions: ${thrown.join(' | ')}`, { cause: error });
			}
			if (entry) {
				telling(c, name).known = entry;
				t.todo(knownLine(entry));
				console.log(`::notice title=${KNOWN_RED}::${c.target.id}: ${name}: ${knownLine(entry)}`);
			}
			throw error;
		}
		for (const entry of known) {
			const line = `${KNOWN_RED} passed: ${name} on ${entry.target} passed though config/known.ts holds it red until ${entry.until}: remove the entry`;
			t.diagnostic(line);
			console.log(`::warning title=${KNOWN_RED} passed::${line}`);
		}
	});
	/** The scenario, once more where its simulator stood still. */
	async function attempts(t: TestContext) {
		const c = context;
		// A scenario whose simulator stood still gave no verdict: once more after the restart, within the
		// limits of `ranAgainFor`; every other failure is the scenario's, as it came.
		for (let attempt = 1; ; attempt++) {
			try {
				return await once(t);
			} catch (error) {
				const again = ranAgainFor(error, c.target.kind, attempt, c.ranAgain ?? 0, error instanceof Error && foundToo.has(error));
				if (!again) throw error;
				if ('refused' in again) throw new DeviceDied(`${again.refused}: ${messageOf(error)}`, { cause: error });
				c.ranAgain = (c.ranAgain ?? 0) + 1;
				const line = `ran again: the simulator stood still for ${again.stillFor} s (${firstLine(error)}); the first attempt's evidence is kept beside the second's`;
				t.diagnostic(line);
				telling(c, name).events.push({ event: 'ran-again', stillFor: again.stillFor });
				console.log(`${name}: ${line}`);
			}
		}
	}
	if (last) lasts.push(register);
	else register();

	/** One attempt at the scenario: what it always was. */
	async function once(t: TestContext) {
		const c = context;
		await c.restarting;
		// A second attempt can wait here past the test's own backstop: node:test has gone on to the next scenario,
		// which must have the browser to itself.
		if (t.signal.aborted) throw new GivenUp(`node:test cancelled the scenario while it waited for the restart: ${firstLine(t.signal.reason)}`);
		// The job's time is up: not run, and failed, so the report names it and the job does not pass; the next wave runs it.
		const deadline = jobDeadline();
		if (deadline !== undefined && Date.now() >= deadline) {
			(c.left ??= new Set()).add(name);
			throw new NeverRan({ why: 'deadline', at: new Date(deadline).toISOString() });
		}
		// A run that stopped (no browser, no restart left, a restart that failed) is not a skip: each
		// scenario after it fails as not run, so the report and the gate count it (ios-26.5-tablet-1 on the
		// rented Mac, 24 Dec 2026: 585 scenarios skipped after a restart that failed).
		if (c.stopped) {
			c.left?.add(name);
			throw new NeverRan(c.stopped);
		}
		if (!c.device) throw new NeverRan({ why: 'no-browser', says: 'the browser did not start' });
		const spent = c.cascade && cascadeEnd(c.cascade);
		if (spent) throw new NeverRan(spent);
		const real = c.device;
		// What the device did between two scenarios, putting something back, is neither's: told here, and not counted.
		for (const note of real.actionNotes?.() ?? []) t.diagnostic(`before this scenario: ${note}`);
		real.events?.();
		const lease = real.lease();
		/** Says what the device did of its own so far; an abandoned lease is not asked. */
		const tellActions = () => {
			for (const note of lease.actionNotes?.() ?? []) t.diagnostic(note);
			telling(c, name).events.push(...(lease.events?.() ?? []));
		};
		let started = false;
		const begun = async () => {
			if (started) return;
			started = true;
			await quietly(() => hooks.start(name, c), 'start');
		};

		// What the scenario runs: reset, its own steps, the page's exceptions.
		let live = true;
		const record: ScenarioScope = { undo: [], found: [], note: (line) => t.diagnostic(line) };
		const body = scenarioScope.run(record, async () => {
			c.site.reset();
			await lease.reset();
			for (const note of lease.resetNotes?.() ?? []) t.diagnostic(note);
			// The site the page was asked for, with every scenario on Android (suite/siteAsked.ts), where a page
			// can be asked: not the API 28 image's Chrome 69, whose screen alone is read.
			const site = c.target.kind === 'android' && !imageChromeBelow(c.target) ? await askedSite(lease) : undefined;
			await begun();
			let hidden: string | undefined;
			let skipped: Error | undefined;
			try {
				await run(t, view(c, lease, () => live));
				// Told by the scenario itself (`Problems.judge`); one that forgot to does not pass.
				const left = record.found.flatMap((kept) => kept.untold());
				if (left.length) {
					const forgotten = Error(left.map((one) => one.says).join(record.found[0].between));
					foundIn.set(forgotten, { findings: left });
					throw forgotten;
				}
			} catch (ended) {
				// What was found before a skip fails: the skip would hide it.
				const error = withFound(ended, ended instanceof Skip || ended instanceof Unsupported ? record.found : []);
				// Kept until it is known whether the screen showed the browser: a skip would hide that it did not.
				if (!(error instanceof Skip || error instanceof Unsupported)) {
					// Where a known red may cover the failure, what the page threw meanwhile is read too (`appThrew`).
					if (known.length && error instanceof Error) {
						const thrown = await pageErrors(c.site, lease, (line) => t.diagnostic(line)).catch(() => []);
						if (thrown.length) appThrew.set(error, thrown);
					}
					throw error;
				}
				skipped = error;
			} finally {
				// A restart before or during the scenario that the screen never showed.
				hidden = live ? lease.notShown?.() : undefined;
				if (hidden) t.diagnostic(hidden);
				if (live) tellActions();
				if (site !== undefined && live) t.diagnostic(siteNote(site, await askedSite(lease)));
			}
			if (hidden) throw Error(hidden);
			if (skipped) throw skipped;
			// On iOS what of the browser's own a scenario leaves over the page (a sheet, an alert, a menu)
			// is its finding: closed only by the next reset, it would otherwise pass unseen.
			if (c.target.kind === 'ios' && lease.popups) {
				const left = await lease.popups.windows();
				if (left.length) throw Error(`The scenario left over the page: ${left.join('; ')}`);
			}
			// On Android a scenario may turn the screen and leave it so (the next reset turns it back):
			// said with the scenario that left it, so a later one that fails upright can be traced to it.
			// Only a note: a screen that cannot be asked fails no scenario here.
			if (c.target.kind === 'android' && lease.orientation && c.screen) {
				const now = await lease.orientation.get().catch(() => undefined);
				const wanted = c.screen.turned ? 'landscape' : 'portrait';
				if (now && now !== wanted) t.diagnostic(`The scenario left the screen ${now}; its configuration is ${wanted}: the next reset turns it back`);
			}
			const errors = await pageErrors(c.site, lease, (line) => t.diagnostic(line));
			if (errors.length) {
				const threw = Error('Exceptions: ' + errors.join(' | '));
				foundIn.set(threw, { findings: errors.map((says) => ({ rule: 'exception', says })) });
				throw threw;
			}
			if (record.skipped !== undefined) throw new Skip(record.skipped);
		});
		// Rejections of a body given up on land nowhere.
		body.catch(() => {});

		let timer: NodeJS.Timeout | undefined;
		let onAbort: (() => void) | undefined;
		const givenUp = new Promise<never>((_, reject) => {
			timer = setTimeout(
				() => reject(new GivenUp(`The scenario took longer than ${Math.round(limit / 60_000)} minutes: it was given up`)),
				limit
			);
			onAbort = () => reject(new GivenUp(`node:test cancelled the scenario: ${firstLine(t.signal.reason)}`));
			t.signal.addEventListener('abort', onAbort, { once: true });
		});
		givenUp.catch(() => {});
		/** Why the browser is to be restarted once the scenario is over, if it is. */
		let restartFor: string | undefined;
		let foundSomething = false;
		try {
			await Promise.race([body, givenUp]);
			noteCascade(c, name, undefined);
		} catch (error) {
			if (error instanceof Skip || error instanceof Unsupported) {
				t.skip(error.message);
				return;
			}
			await begun();
			// Whether the browser died, the simulator stood still or the device failed is asked of what ended the
			// scenario; what is reported says too what its checks had found before.
			const said = withFound(error, record.found);
			foundSomething = foundToo.has(said);
			const { findings = [], endedBy } = foundIn.get(said) ?? {};
			Object.assign(telling(c, name), { findings: [...findings], endedBy });
			if (error instanceof GivenUp) {
				noteCascade(c, name, error);
				tellActions();
				// Its code may still run: nothing it does reaches the browser or the site from now on.
				live = false;
				lease.abandon();
				await quietly(() => hooks.failed(name, said, c), 'failed');
				restartFor = error.message;
				throw said;
			}
			await quietly(() => hooks.failed(name, said, c), 'failed');
			const died =
				isDeath(error) ||
				(!(error instanceof Abandoned) &&
					!(await within(() => real.alive(), ALIVE_TIMEOUT, 'Asking whether the browser lives').catch(() => false)));
			if (died) restartFor = firstLine(error);
			// The same failure of the browser's side in a row: the browser started again, once; then the
			// rest is not run, and fails.
			else if (noteCascade(c, name, error))
				restartFor = `the same failure of the browser's side in ${CASCADE} scenarios in a row: ${firstLine(error)}`;
			// The scenario fails all the same, and says so in the report; with no restart left the rest still runs.
			else if (c.restartsLeft > 0 && deletionUnanswered(error, real.info)) {
				restartFor = firstLine(error);
				const unanswered = Error(
					`${messageOf(said)}: Firefox never answered the suite's deletion of the app's database; it is started again with a new profile for the scenarios after this one`,
					{ cause: error }
				);
				if (foundSomething) foundToo.add(unanswered);
				throw unanswered;
			}
			throw said;
		} finally {
			live = false;
			clearTimeout(timer);
			if (onAbort) t.signal.removeEventListener('abort', onAbort);
			// What the scenario changed in the app goes back: now, or once the browser is restarted.
			const restores = record.undo.reverse();
			if (!restartFor) for (const restore of restores) await quietly(() => restore(real, c.site), 'undo');
			// Before the restart: the hook looks at the browser as the scenario left it.
			await quietly(() => hooks.finished(name, c), 'finished');
			c.active = undefined;
			if (restartFor) void restart(c, name, restartFor, restores, { found: foundSomething });
		}
	}
}
