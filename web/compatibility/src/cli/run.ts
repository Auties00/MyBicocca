// Runs one target of the matrix, on CI or locally, the same way:
//
//   node src/cli/run.ts <target-id> [--headless] [--boot] [--results <folder>]
//
// It provisions the machine once through the target's device module (desktop: the browser, its driver,
// policies on CI; Android: the booted emulator, inside android-emulator-runner on CI, or one started
// here with --boot; iOS: Xcode, Appium, WDA and one fresh simulator), then runs src/cli/screen.ts once
// per screen configuration (Android up to three, iOS and desktops one), each in its own process. The
// job's restarts (src/suite/context.ts) are handed from one configuration to the next. Every
// configuration runs whatever the others did: the exit code is 1 when any failed, or provisioning did.
//
// A cancelled job (SIGINT, SIGTERM, or an IPC stop message) starts no further configuration: the one
// running is asked to stop, writes its report and closes its browser, and the job ends with 130 or 143.
//
// When provisioning fails, the configurations still run: their first scenario fails with the reason
// and the rest fail as "Not run", so the job leaves a report that says what happened. Not when the machine never got
// ready (SetupStopped): the job ends there, for another machine to run the target. A Mac that stood still took 22
// minutes to start the configuration that had nothing to run (CI run 52878852159).
//
// A job that lost its device halfway, or ran out of time, leaves its verdicts, and says how many checks are left (MYBICOCCA_CHECKS_LEFT in
// GITHUB_ENV): the next wave's job is given those results (MYBICOCCA_TOLD), runs the rest, and passes only if both did.
//
// Environment (validated): CI (policies and system packages only when "true"), MYBICOCCA_RESULTS,
// MYBICOCCA_CACHE, MYBICOCCA_ONLY (a regular expression over scenario names), MYBICOCCA_HEADLESS, and
// the device modules' own (MYBICOCCA_DRIVERS, MYBICOCCA_FIREFOX_APP, ANDROID_HOME...).
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import type { Target } from '../config/schema.ts';
import { MAX_RESTARTS, RESTARTS_FILE } from '../suite/context.ts';
import { Env } from '../config/env.ts';
import { configurations, findTarget, resultsFor } from './common.ts';
import { firstLine, messageOf } from '../errors.ts';
import { leftOver, takeTold, toldPassed } from '../report/told.ts';
import { SetupStopped, markStopped, tellJob } from '../setup/steadily.ts';
import { SimulatorStill } from '../devices/device.ts';

type Environment = ReturnType<typeof Env.parse>;

const SCREEN = fileURLToPath(new URL('./screen.ts', import.meta.url));

interface Provisioned {
	/** What each configuration's process needs from provisioning, in its environment. */
	env: Record<string, string>;
	/** What ends the job's machine state (the simulator goes). */
	cleanup?: () => Promise<void>;
}

/** Provisions the machine through the device module, once per job. */
async function provision(target: Target, env: Environment, boot: boolean): Promise<Provisioned> {
	// The process tests' stand-in for the device modules (src/suite/process.test.ts).
	if (env.MYBICOCCA_TEST_DEVICES) {
		const fake = (await import(pathToFileURL(env.MYBICOCCA_TEST_DEVICES).href)) as { provision?(t: Target): Promise<Record<string, string>> };
		return { env: (await fake.provision?.(target)) ?? {} };
	}
	if (target.kind === 'ios') {
		const ios = await import('../devices/ios/index.ts');
		const done = await ios.provision(target);
		return { env: ios.environment(done), cleanup: () => ios.cleanup(done.udid) };
	}
	if (target.kind === 'android') {
		if (boot) await (await import('../devices/android/index.ts')).boot(target);
		await (await import('../devices/android/index.ts')).provision(target, env.MYBICOCCA_CACHE);
		return { env: {} };
	}
	const desktop = await import('../devices/desktop/index.ts');
	const installed = await desktop.provision(target, { cacheDir: env.MYBICOCCA_CACHE, system: env.CI === 'true' });
	return { env: { MYBICOCCA_INSTALLED: JSON.stringify(installed) } };
}

/** Why the job is being stopped (SIGINT or SIGTERM), once it is: no configuration starts after it. */
let stopped: NodeJS.Signals | undefined;
/** Stops the configuration running now, if one is. */
let stopChild: ((signal: NodeJS.Signals) => void) | undefined;

/**
 * A cancelled job: SIGINT or SIGTERM, or, from a parent that cannot signal (tests on Windows, where a
 * signal sent to a process ends it at once), an IPC message `{ stop: 'SIGTERM' }`. The configuration
 * running now is asked to stop the same way (its signal where signals reach handlers, and the message
 * always); it writes its report, finishes its film and closes the browser and the site itself.
 *
 * GitHub sends a cancelled step's own process SIGINT (Ctrl-C on Windows), after 7.5 s SIGTERM (Ctrl-Break) and kills it 2.5 s later:
 * so the workflow starts this command with `exec`, as a shell would keep the signals to itself, and Ctrl-Break, which ends
 * a Node process that doesn't listen for it, asks for the stop too.
 */
function onStop(signal: NodeJS.Signals) {
	if (!stopped) process.stderr.write(`Stopping on ${signal}: no further configuration starts\n`);
	stopped ??= signal;
	stopChild?.(signal);
}
process.on('SIGINT', onStop);
process.on('SIGTERM', onStop);
if (process.platform === 'win32') process.on('SIGBREAK', () => onStop('SIGTERM'));
process.on('message', (message) => {
	const signal = (message as { stop?: unknown } | null)?.stop;
	if (signal === 'SIGINT' || signal === 'SIGTERM') onStop(signal);
});

/** How long a configuration asked to stop has before it is killed. */
const STOP_GRACE = 3 * 60_000;

/** Runs one configuration's process to its end; its exit code (1 if it was killed). */
function configuration(target: Target, index: number, results: string, env: Record<string, string>): Promise<number> {
	return new Promise((done) => {
		const child = spawn(process.execPath, [SCREEN, target.id, String(index), '--results', results], {
			stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
			env: { ...process.env, ...env }
		});
		let killer: NodeJS.Timeout | undefined;
		stopChild = (signal) => {
			if (child.connected) child.send({ stop: signal }, () => {});
			if (process.platform !== 'win32') child.kill(signal);
			killer ??= setTimeout(() => child.kill('SIGKILL'), STOP_GRACE);
		};
		const end = (code: number) => {
			stopChild = undefined;
			clearTimeout(killer);
			done(code);
		};
		child.on('error', (error) => {
			process.stderr.write(`The configuration ${index + 1} could not start: ${error.message}\n`);
			end(1);
		});
		child.on('exit', (code, signal) => end(code ?? (signal ? 1 : 0)));
		if (stopped) stopChild(stopped);
	});
}

/** The restarts a configuration left; what was handed to it when it wrote nothing readable. */
function restartsLeft(results: string, handed: number): number {
	const file = join(results, RESTARTS_FILE);
	if (!existsSync(file)) return handed;
	const left = Number(readFileSync(file, 'utf8').trim());
	return Number.isInteger(left) && left >= 0 && left <= handed ? left : handed;
}

async function main(): Promise<number> {
	const { positionals, values } = parseArgs({
		allowPositionals: true,
		options: {
			headless: { type: 'boolean', default: false },
			boot: { type: 'boolean', default: false },
			results: { type: 'string' }
		}
	});
	const env = Env.parse(process.env);
	const target = findTarget(positionals[0]);
	const root = values.results ?? env.MYBICOCCA_RESULTS;

	if (env.MYBICOCCA_TOLD) for (let index = 0; index < configurations(target); index++) takeTold(resultsFor(env.MYBICOCCA_TOLD, target, index), resultsFor(root, target, index));

	let provisioned: Provisioned = { env: {} };
	let failure: string | undefined;
	// Tried once more before any scenario runs, the first failure said: one failed `defaults write`
	// lost a whole target (CI run 51320866412, iPadOS 27.0: ios-27.0-tablet-2, 434 scenarios skipped).
	for (let attempt = 1; attempt <= 2; attempt++) {
		try {
			console.log(`Provisioning ${target.id}${attempt > 1 ? ' once more' : ''}`);
			provisioned = await provision(target, env, values.boot);
			if (failure && env.CI === 'true') console.log(`::warning title=Provisioning ${target.id} on its second try::${failure}`);
			failure = undefined;
			break;
		} catch (error) {
			// A Mac that stood still gave no answer at the second try either, in none of eight jobs (CI runs 52878852159
			// and 53017330283): the next wave has another machine for the target.
			const stopped = error instanceof SimulatorStill ? new SetupStopped(error.message) : error;
			failure = firstLine(stopped);
			process.stderr.write(`Provisioning ${target.id} failed: ${(error as Error)?.stack ?? error}\n`);
			if (stopped instanceof SetupStopped) {
				markStopped(stopped);
				return 1;
			}
			if (attempt === 2 && env.CI === 'true') console.log(`::error title=Provisioning ${target.id}::${failure}`);
		}
	}

	const codes: number[] = [];
	let left = MAX_RESTARTS;
	try {
		for (let index = 0; index < configurations(target) && !stopped; index++) {
			const results = resultsFor(root, target, index);
			console.log(`Configuration ${index + 1} of ${configurations(target)}: ${results}`);
			const code =
				await configuration(target, index, results, {
					...provisioned.env,
					MYBICOCCA_RESTARTS_LEFT: String(left),
					...(values.headless ? { MYBICOCCA_HEADLESS: '1' } : {}),
					...(failure ? { MYBICOCCA_PROVISION_FAILED: failure } : {})
				});
			codes.push(code || (toldPassed(results) ? 0 : 1));
			left = restartsLeft(results, left);
			const checks = leftOver(results);
			if (checks) tellJob('MYBICOCCA_CHECKS_LEFT', checks);
		}
	} finally {
		await provisioned.cleanup?.().catch((error: unknown) => process.stderr.write(`Cleaning up failed: ${messageOf(error)}\n`));
	}
	const bad = codes.map((code, i) => (code ? i + 1 : 0)).filter(Boolean);
	if (stopped) {
		console.log(`${target.id}: stopped on ${stopped} after ${codes.length} of ${configurations(target)} configurations`);
		return stopped === 'SIGINT' ? 130 : 143;
	}
	console.log(
		`${target.id}: ${codes.length - bad.length} of ${codes.length} configurations passed${bad.length ? ` (failed: ${bad.join(', ')})` : ''}; ${left} of ${MAX_RESTARTS} restarts left`
	);
	return failure || bad.length ? 1 : 0;
}

main().then(
	(code) => process.exit(code),
	(error: unknown) => {
		process.stderr.write(`${(error as Error)?.stack ?? error}\n`);
		process.exit(1);
	}
);
