// One screen configuration of a target, in a process of its own (src/cli/run.ts starts one per
// configuration):
//
//   node src/cli/screen.ts <target-id> <configuration index> --results <folder>
//
// It serves the site with the options the target needs, builds the suite's context (the browser is
// started by the suite's first scenario, through `launch`), sets the report's hooks, and runs the
// suite's files with node:test's `run()` in this process (`isolation: 'none'`), its events composed
// with the report's reporter.
//
// Why `run()` here rather than `node --test screen.ts`: the areas must be imported once, after the
// context exists (each defines its scenarios from the target and screen), into the same module graph
// as the context, the reporter and the hooks. `run({ files: [suite.ts], isolation: 'none' })` imports
// the one entry (src/cli/suite.ts, which imports the areas) exactly once into this process, so every
// scenario is registered once; and the process keeps control after the last test, to wait for a
// restart still running, close the browser and the site, and write the restarts left. Under
// `node --test`, screen.ts would itself be a test file whose context exists only once it has been
// imported, and nothing could close the device after the reporter's last write.
//
// The exit code is 1 when the configuration's report counts a failure (or none was written), else 0.
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { run } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import type { Screen, Target } from '../config/schema.ts';
import type { Device } from '../devices/device.ts';
import { install, finish } from '../report/evidence.ts';
import { REPORT_FILE } from '../report/names.ts';
import { reporter } from '../report/reporter.ts';
import type { Site, SiteOptions } from '../site/contract.ts';
import { serve } from '../site/server.ts';
import { begin, MAX_RESTARTS, saveRestarts, type Context } from '../suite/context.ts';
import { ScreenEnv } from '../config/env.ts';
import { findTarget, resultsFor, screenOf } from './common.ts';
import { messageOf } from '../errors.ts';

type Env = ReturnType<typeof ScreenEnv.parse>;

/** The entry that imports the target's areas of the suite (src/cli/suite.ts). */
const SUITE = fileURLToPath(new URL('./suite.ts', import.meta.url));

/**
 * A device module standing in for the real ones, for the process tests only (src/suite/process.test.ts): it
 * exports `launch(target, screen, site, results)`, and may export `siteOptions(target)`.
 */
interface TestDevices {
	launch(target: Target, screen: Screen | undefined, site: Site, results: string): Promise<Device>;
	siteOptions?(target: Target): SiteOptions;
}
const testDevices = (env: Env) => (env.MYBICOCCA_TEST_DEVICES ? (import(pathToFileURL(env.MYBICOCCA_TEST_DEVICES).href) as Promise<TestDevices>) : undefined);

/** The site's options the target's device needs. */
async function siteOptions(target: Target, env: Env): Promise<SiteOptions> {
	const fake = await testDevices(env);
	if (fake) return fake.siteOptions?.(target) ?? {};
	if (target.kind === 'ios') return (await import('../devices/ios/index.ts')).siteOptions(target);
	if (target.kind === 'android') {
		// The probe serves the browsers not yet driven through their driver (Firefox).
		const { driving } = await import('../devices/android/index.ts');
		return { probe: driving(target) === 'probe' };
	}
	return {};
}

/** Starts the target's browser on the blank page, as the suite's first scenario asks. */
async function launch(target: Target, screen: Screen | undefined, site: Site, results: string, env: Env): Promise<Device> {
	if (env.MYBICOCCA_PROVISION_FAILED) throw Error(`Provisioning failed, so the browser was not started: ${env.MYBICOCCA_PROVISION_FAILED}`);
	const fake = await testDevices(env);
	if (fake) return fake.launch(target, screen, site, results);
	if (target.kind === 'ios') {
		const ios = await import('../devices/ios/index.ts');
		return ios.launch(target, screen!, { site, results });
	}
	if (target.kind === 'android') {
		const android = await import('../devices/android/index.ts');
		return android.launch(target, screen!, { site, results, cache: env.MYBICOCCA_CACHE });
	}
	const desktop = await import('../devices/desktop/index.ts');
	return desktop.launch(target, {
		blank: site.url('demo', '__ci/blank'),
		installed: env.MYBICOCCA_INSTALLED,
		headless: env.MYBICOCCA_HEADLESS === '1',
		results,
		cacheDir: env.MYBICOCCA_CACHE,
		language: 'it'
	});
}

/** Gives up on a promise after `ms`, so a hung browser cannot keep the process (and its job). */
function bounded(work: Promise<unknown>, ms: number, what: string) {
	let timer: NodeJS.Timeout | undefined;
	return Promise.race([
		work.catch((error: unknown) => process.stderr.write(`${what} failed: ${messageOf(error)}\n`)),
		new Promise<void>((done) => {
			timer = setTimeout(() => {
				process.stderr.write(`${what} took longer than ${ms / 1000} s: given up\n`);
				done();
			}, ms);
		})
	]).finally(() => clearTimeout(timer));
}

/** Whether the configuration's report counts a failure; a missing or unreadable report counts as one. */
function failed(results: string): boolean {
	const file = resolve(results, REPORT_FILE);
	if (!existsSync(file)) return true;
	try {
		const report = JSON.parse(readFileSync(file, 'utf8')) as { results?: { summary?: { failed?: number } } };
		return (report.results?.summary?.failed ?? 1) > 0;
	} catch {
		return true;
	}
}

async function main() {
	const { positionals, values } = parseArgs({
		allowPositionals: true,
		options: { results: { type: 'string' } }
	});
	const env = ScreenEnv.parse(process.env);
	const target = findTarget(positionals[0]);
	const index = Number(positionals[1] ?? 0);
	if (!Number.isInteger(index) || index < 0) throw Error(`The configuration index is a whole number from 0, not ${positionals[1]}`);
	const screen = screenOf(target, index);
	const results = resolve(values.results ?? resultsFor(env.MYBICOCCA_RESULTS, target, index));
	mkdirSync(results, { recursive: true });

	const site = await serve(await siteOptions(target, env));
	const context: Context = {
		target,
		screen,
		site,
		results,
		restartsLeft: env.MYBICOCCA_RESTARTS_LEFT ?? MAX_RESTARTS,
		unprevented: new Set(),
		launch: () => launch(target, screen, site, results, env)
	};
	saveRestarts(context);
	install(context);
	begin(context);

	// A promise nobody waits for (a driver's late answer, a scenario given up) must not end the process
	// before the browser and the site are closed: it is said, and node:test attributes it while it runs.
	process.on('unhandledRejection', (error) => process.stderr.write(`A rejection nobody waited for: ${(error as Error)?.stack ?? error}\n`));
	stopOn(context);

	const events = run({ files: [SUITE], isolation: 'none', concurrency: false });
	for await (const line of events.compose(reporter(context))) process.stdout.write(String(line));

	// The browser is closed only once a restart still running is over, and never waited for forever.
	if (context.restarting) await bounded(context.restarting, 20 * 60_000, 'The last restart');
	await close(context);
	return failed(results) ? 1 : 0;
}

/** The film finished, the browser and the site closed, the restarts left written: each bounded. */
async function close(context: Context) {
	await bounded(finish(), 120_000, 'Finishing the film');
	if (context.device) await bounded(context.device.close(), 120_000, 'Closing the browser');
	saveRestarts(context);
	await bounded(context.site.close(), 30_000, 'Closing the site');
}

/**
 * A cancelled job (SIGINT, SIGTERM) or a stop message from run.ts over IPC (`{ stop: signal }`: on
 * Windows a signal sent to a process ends it without running any handler): the report's own handler
 * writes ctrf.json at once and again once the film is finished; this one waits for that, closes the
 * browser and the site, and ends the process. With this listener there, the reporter's leaves the
 * ending to it. A stop message raises the signal's event in this process, so both handlers run.
 */
function stopOn(context: Context) {
	let stopping: Promise<void> | undefined;
	const stop = (signal: NodeJS.Signals) => {
		stopping ??= (async () => {
			process.stderr.write(`Stopping on ${signal}: the report is written, the browser and the site closed\n`);
			await bounded(finish(), 60_000, 'Finishing the film');
			// The reporter writes the report again right after the film is finished.
			await delay(500);
			await close(context);
			process.exit(signal === 'SIGINT' ? 130 : 143);
		})();
	};
	process.on('SIGINT', stop);
	process.on('SIGTERM', stop);
	// GitHub's second signal on Windows reaches this process as well, and would end it at once.
	if (process.platform === 'win32') process.on('SIGBREAK', () => process.emit('SIGTERM', 'SIGTERM'));
	process.on('message', (message) => {
		const signal = (message as { stop?: unknown } | null)?.stop;
		if (signal === 'SIGINT' || signal === 'SIGTERM') process.emit(signal, signal);
	});
}

main().then(
	(code) => process.exit(code),
	(error: unknown) => {
		process.stderr.write(`${(error as Error)?.stack ?? error}\n`);
		process.exit(1);
	}
);
