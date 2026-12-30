// The process model end to end: src/cli/run.ts provisions once through a stand-in device module
// (fixtures/devices.ts), runs src/cli/screen.ts once per screen configuration of a three-screen
// Android target (one emulator's three configurations in one job, MYBICOCCA_TEST_TARGETS: the matrix
// runs each in a job of its own), each running src/cli/suite.ts with node:test in its own process (isolation none),
// the real start scenario and fixtures/area.ts as its suite, on the real site over two small builds.
// - The job's restarts are handed from one configuration to the next: a browser that dies once in each
//   leaves 2, then 1, then 0, written back in each one's results and said at the end.
// - The policy and flags checks of the start area are scenarios of their own: when they fail, the
//   browser goes on and the next scenario runs.
// - A stopped job (SIGTERM; on Windows, where a signal ends a process without running its handlers,
//   the cooperative IPC stop message run.ts also takes) starts no further configuration; the one
//   running writes its report (marked interrupted), closes its browser and ends; the job ends with 143.
// - So does a cancelled desktop job, started as the workflow starts it and signalled as GitHub does: its film is finished first.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { validate } from 'ctrf';
import { targets } from '../config/matrix.ts';
import type { Target } from '../config/schema.ts';
import { JobOutcome, OUTCOME_FILE } from '../contracts/job.ts';
import { makeBuilds } from '../site/sampleBuilds.ts';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const RUN = here('../cli/run.ts');
/** An emulator's three configurations as one target, as a laptop may run them. */
const three = targets.filter((t) => t.kind === 'android' && /^android-\d+-phone-chrome-[1-3]-part1$/.test(t.id)).slice(0, 3);
const android = { ...three[0], id: 'android-test-phone-chrome', part: undefined, screens: three.flatMap((t) => (t.kind === 'android' ? t.screens : [])) } as Target;
const desktop = targets.find((t) => t.kind === 'desktop' && t.browser === 'chrome')!;
const builds = makeBuilds();
after(() => builds.remove());

/** The command of the workflow's step that runs a target, in a file, as GitHub's runner starts it. */
function stepOf(target: Target, folder: string): [string, string[]] {
	const workflow = readFileSync(here('../../../../.github/workflows/web-compatibility-group.yml'), 'utf8');
	const command = /- name: Run the target\n(?: {8}.*\n)*? {8}run: (.*)/.exec(workflow)![1];
	const file = join(folder, 'step.sh');
	writeFileSync(file, command.replace('${{ matrix.id }}', target.id) + '\n');
	return ['bash', ['--noprofile', '--norc', '-e', '-o', 'pipefail', file]];
}

function job(which: string, extra: NodeJS.ProcessEnv = {}, target: Target = android, asStep = false) {
	const folder = mkdtempSync(join(tmpdir(), 'suite-process-'));
	const log = join(folder, 'log');
	const results = join(folder, 'results');
	const env: NodeJS.ProcessEnv = {
		...process.env,
		MYBICOCCA_RESULTS: results,
		MYBICOCCA_TEST_DEVICES: here('./fixtures/devices.ts'),
		MYBICOCCA_TEST_SUITE: [here('./areas/start.ts'), here('./fixtures/area.ts')].join(';'),
		MYBICOCCA_TEST_TARGETS: JSON.stringify([android]),
		MYBICOCCA_FIXTURE_CASE: which,
		MYBICOCCA_FIXTURE_LOG: log,
		MYBICOCCA_PROD_BUILD: builds.prod,
		MYBICOCCA_DEMO_BUILD: builds.demo,
		CI: 'false',
		GITHUB_ACTIONS: 'false',
		...extra
	};
	delete env.NODE_TEST_CONTEXT;
	delete env.MYBICOCCA_ONLY;
	const [program, args] = asStep ? stepOf(target, folder) : [process.execPath, [RUN, target.id]];
	const child = spawn(program, args, { cwd: here('../..'), env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
	let output = '';
	child.stdout!.on('data', (chunk) => (output += chunk));
	child.stderr!.on('data', (chunk) => (output += chunk));
	const exited = new Promise<number | null>((done) => child.on('exit', (code) => done(code)));
	const lines = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []);
	const screen = (n: number) => (target.kind === 'android' ? join(results, target.id, `screen-${n}`) : join(results, target.id));
	const report = (n: number) => JSON.parse(readFileSync(join(screen(n), 'ctrf.json'), 'utf8'));
	return { child, exited, lines, results, screen, report, output: () => output };
}

const status = (report: { results: { tests: { name: string; status: string }[] } }, name: string) =>
	report.results.tests.find((t) => t.name === name)?.status;

/** How the job says it ended, by the command its results step runs (cli/outcome.ts); without the version and the run. */
async function ended(target: Target, results: string) {
	const env = { ...process.env, MYBICOCCA_TEST_TARGETS: JSON.stringify([target]) };
	await promisify(execFile)(process.execPath, [here('../cli/outcome.ts'), target.id, results], { env });
	const { job, screens } = JobOutcome.parse(JSON.parse(readFileSync(join(results, OUTCOME_FILE), 'utf8')));
	return { job, screens };
}

test('the job hands its restarts from one configuration to the next', { timeout: 300_000 }, async () => {
	const { exited, lines, screen, report, results, output } = job('restarts');
	const code = await exited;
	assert.equal(code, 1, output());
	assert.deepEqual(await ended(android, results), {
		job: { target: android.id },
		screens: [1, 2, 3].map((n) => {
			const { tests, failed, skipped } = report(n).results.summary;
			return { state: 'failed', ran: tests - skipped, skipped, failed, left: 0, lost: [] };
		})
	});
	assert.equal(lines().filter((l) => l.startsWith('provisioned')).length, 1, 'provisioned once per job');
	for (const [n, left] of [
		[1, 2],
		[2, 1],
		[3, 0]
	]) {
		assert.equal(readFileSync(join(screen(n), 'restarts-left'), 'utf8'), String(left), `configuration ${n}`);
		const r = report(n);
		assert.ok(validate(r).valid, `configuration ${n}'s report follows CTRF`);
		assert.equal(status(r, 'the browser starts'), 'passed');
		assert.equal(status(r, 'dies'), 'failed');
		assert.equal(status(r, 'after'), 'passed', `configuration ${n}: the next scenario ran after the restart`);
		assert.equal(r.results.tests.at(-1).name, 'kept for last', `configuration ${n}: a scenario kept back runs, after every other`);
		assert.equal(status(r, 'kept for last'), 'passed');
		assert.ok(lines().includes(`screen-${n} restarted`) && lines().includes(`screen-${n} closed`), lines().join('\n'));
	}
	assert.match(output(), /0 of 3 restarts left/);
});

test("the policy and flags checks fail on their own: the browser goes on, nothing is skipped", { timeout: 300_000 }, async () => {
	// CI=true: where provisioning writes policies, so the check runs.
	const { exited, screen, report, output } = job('policies', { CI: 'true' });
	assert.equal(await exited, 1, output());
	const r = report(1);
	assert.equal(status(r, 'the browser starts'), 'passed');
	assert.equal(status(r, 'the policies took effect'), 'failed');
	assert.equal(status(r, 'the browser reads its flags'), 'failed');
	assert.equal(status(r, 'after the policies'), 'passed', 'a failed policy check stops nothing');
	assert.equal(readFileSync(join(screen(1), 'restarts-left'), 'utf8'), '3', 'and restarts nothing');
});

test("a desktop's policy check runs on the browser itself, through the desktop module, and fails alone", { timeout: 300_000 }, async () => {
	const { exited, lines, report, output } = job('policies', { CI: 'true', MYBICOCCA_FIXTURE_PLATFORM: 'desktop' }, desktop);
	assert.equal(await exited, 1, output());
	const r = report(1);
	assert.equal(status(r, 'the policies took effect'), 'failed');
	assert.match(JSON.stringify(r), /TranslateEnabled/);
	assert.equal(status(r, 'the browser reads its flags'), 'skipped');
	assert.equal(status(r, 'after the policies'), 'passed');
	assert.ok(lines().some((l) => l.endsWith(' policies checked')), lines().join('\n'));
});

test("a machine that never gets ready is tried once by the job, and marked: its fault, not the app's", { timeout: 300_000 }, async () => {
	const marks = join(mkdtempSync(join(tmpdir(), 'suite-env-')), 'env');
	const { exited, lines, results, output } = job('setup-stopped', { CI: 'true', GITHUB_ENV: marks });
	assert.equal(await exited, 1, output());
	assert.equal(lines().filter((l) => l.startsWith('provisioned')).length, 1, 'its commands ran twice already');
	assert.equal(readFileSync(marks, 'utf8'), "MYBICOCCA_SETUP_STOPPED=The machine's setup stopped: `apt-get update` brought nothing for 3 minutes, twice\n");
	assert.equal(existsSync(results), false, 'it ends there: no configuration runs');
});

test("a simulator that gives no answer before the browser is opened is the machine's fault, a browser that does not open is not", { timeout: 300_000 }, async () => {
	for (const [which, step, asked] of [['still', 'launching', 'appinfo'], ['hangs', 'launching', undefined], ['hangs-then-still', 'launching', 'appinfo'], ['no-session', 'launching', undefined]] as const) {
		const marks = join(mkdtempSync(join(tmpdir(), 'suite-env-')), 'env');
		const { exited, lines, report, output } = job(which, { CI: 'true', GITHUB_ENV: marks, MYBICOCCA_FIXTURE_PLATFORM: 'desktop' }, desktop);
		assert.equal(await exited, 1, output());
		assert.equal(lines().filter((l) => l.startsWith(step)).length, 2, 'tried twice');
		const said = which === 'no-session' ? 'ECONNRESET' : asked && `The simulator gave no answer before the browser was opened: simctl ${asked}`;
		assert.equal(existsSync(marks) && readFileSync(marks, 'utf8'), said !== undefined && `MYBICOCCA_SETUP_STOPPED=The machine's setup stopped: ${said}\n`);
		const start = report(1).results.tests.find((t: { name: string }) => t.name === 'the browser starts');
		assert.equal(start.status, 'failed');
		assert.equal(start.extra.kind === 'infrastructure', said !== undefined, start.extra.kind);
		assert.equal(report(1).results.tests.every((t: { extra: { left?: true } }) => t.extra.left), said !== undefined, 'all of it is left to the next wave');
	}
	const marks = join(mkdtempSync(join(tmpdir(), 'suite-env-')), 'env');
	const { exited, lines, results, output } = job('still-at-boot', { CI: 'true', GITHUB_ENV: marks });
	assert.equal(await exited, 1, output());
	assert.equal(lines().filter((l) => l.startsWith('provisioned')).length, 1, 'not tried again on a machine that stands still');
	assert.match(readFileSync(marks, 'utf8'), /^MYBICOCCA_SETUP_STOPPED=.*: simctl boot\n$/);
	assert.equal(existsSync(results), false, 'it ends there: no configuration runs');
});

test('a job that loses its device halfway keeps what it told, and the next wave runs only the rest', { timeout: 300_000 }, async () => {
	const marks = join(mkdtempSync(join(tmpdir(), 'suite-env-')), 'env');
	const first = job('lost', { GITHUB_ENV: marks }, desktop);
	assert.equal(await first.exited, 1, first.output());
	assert.match(readFileSync(marks, 'utf8'), /^MYBICOCCA_CHECKS_LEFT=2 of \d+ checks are left\. The browser could not be restarted after loses it: .*its window is gone\n$/);

	const [{ state, left }] = (await ended(desktop, first.results)).screens as { state: string; left?: number }[];
	assert.deepEqual([state, left], ['failed', 2]);

	const again = async (told: string) => {
		const second = job('lost-before', { GITHUB_ENV: marks, MYBICOCCA_TOLD: told }, desktop);
		const code = await second.exited;
		assert.deepEqual(second.lines().filter((l) => / open /.test(l)).map((l) => l.replace(/.* open /, '')), ['loses it', 'still there', 'after'], second.output());
		assert.equal(status(second.report(1), 'told'), undefined);
		assert.equal(status(second.report(1), 'after'), 'passed');
		const kept = JSON.parse(readFileSync(join(second.screen(1), 'wave-1/ctrf.json'), 'utf8'));
		assert.equal(status(kept, 'loses it') ?? status(kept, 'after'), undefined);
		return { code, told: status(kept, 'told'), state: (await ended(desktop, second.results)).screens[0].state };
	};
	const passing = join(mkdtempSync(join(tmpdir(), 'suite-told-')), 'results');
	cpSync(first.results, passing, { recursive: true });
	const file = join(passing, desktop.id, 'ctrf.json');
	const report = JSON.parse(readFileSync(file, 'utf8'));
	for (const t of report.results.tests) if (t.name === 'told') t.status = 'passed';
	writeFileSync(file, JSON.stringify(report));
	const lines = readFileSync(marks, 'utf8');
	assert.deepEqual(await again(first.results), { code: 1, told: 'failed', state: 'failed' }, 'a failure told before stays one');
	assert.deepEqual(await again(passing), { code: 0, told: 'passed', state: 'passed' });
	assert.equal(readFileSync(marks, 'utf8'), lines, 'nothing is left any more');
});

test("a job past its deadline runs nothing more: every scenario left fails, named, is left to the next wave, and the job fails", { timeout: 300_000 }, async () => {
	const marks = join(mkdtempSync(join(tmpdir(), 'suite-env-')), 'env');
	const { exited, report, lines, output } = job('deadline', { GITHUB_ENV: marks, MYBICOCCA_DEADLINE: new Date(Date.now() - 60_000).toISOString() });
	const code = await exited;
	assert.notEqual(code, 0, output());
	assert.notEqual(code, 143, 'failed, not stopped');
	const r = report(1);
	assert.ok(validate(r).valid);
	// The start itself is the browser's launch, not a scenario: the deadline holds for the scenarios.
	for (const name of ['the policies took effect', 'after the deadline']) {
		const entry = r.results.tests.find((t: { name: string }) => t.name === name);
		assert.equal(entry?.status, 'failed', `${name}: ${JSON.stringify(entry)}`);
		assert.match(entry.message, /Not run: the job's time ran out/);
		assert.equal(entry.extra.left, true, name);
		assert.deepEqual([entry.extra.outcome.state, entry.extra.outcome.cause.why], ['not-run', 'deadline']);
	}
	assert.match(readFileSync(marks, 'utf8'), /^MYBICOCCA_CHECKS_LEFT=(\d+) of \d+ checks are left\. Not run: the job's time ran out/);
	assert.ok(!lines().some((l: string) => l.includes('open after the deadline')), 'the scenario did not run');
});

test('a stopped job starts no further configuration; the one running reports, closes and ends', { timeout: 300_000 }, async () => {
	const { child, exited, lines, screen, report, output } = job('hang');
	for (let i = 0; !lines().includes('screen-1 open hanging'); i++) {
		if (i > 600) assert.fail(`The hanging scenario never started: ${output()}`);
		await delay(200);
	}
	// Signals reach handlers only off Windows; there, run.ts takes the same stop as an IPC message.
	if (process.platform === 'win32') child.send({ stop: 'SIGTERM' });
	else child.kill('SIGTERM');
	const code = await exited;
	assert.equal(code, 143, output());
	const r = report(1);
	assert.ok(validate(r).valid);
	assert.match(JSON.stringify(r), /interrupted \(SIGTERM\)/);
	const hung = r.results.tests.find((t: { name: string }) => t.name === 'hangs');
	assert.deepEqual([hung?.status, hung?.rawStatus], ['other', 'interrupted'], 'the scenario that ran is there, neither passed nor failed');
	assert.ok(lines().includes('screen-1 closed'), lines().join('\n'));
	assert.ok(!existsSync(screen(2)), 'the second configuration never started');
});

// GitHub signals the step's own process alone, which is the shell unless the command took its place. Windows
// has no such signal to send from here: the stop message stands for it.
test("a cancelled desktop job finishes its film and its report before it ends, whatever is ended with the process", { timeout: 300_000 }, async () => {
	const windows = process.platform === 'win32';
	const { child, exited, lines, report, output } = job('hang', { MYBICOCCA_FIXTURE_PLATFORM: 'desktop' }, desktop, !windows);
	for (let i = 0; !lines().includes(`${desktop.id} open hanging`); i++) {
		if (i > 600) assert.fail(`The hanging scenario never started: ${output()}`);
		await delay(200);
	}
	if (windows) child.send({ stop: 'SIGINT' });
	else child.kill('SIGINT');
	const code = await Promise.race([exited, delay(60_000, 'still running after a minute', { ref: false })]);
	// What a shell that kept the signal to itself left running is ended by the message, which reaches it either way.
	if (typeof code === 'string') child.send({ stop: 'SIGTERM' });
	assert.equal(code, 130, output());
	assert.match(JSON.stringify(report(1)), /interrupted \(SIGINT\)/);
	assert.deepEqual(lines().slice(-4), [`${desktop.id} film finished`, `${desktop.id} closed`, `${desktop.id} left over ended`, 'job left over ended']);
});

test('the scenario a stop cuts short is interrupted; one whose browser had died by itself stays red', { timeout: 300_000 }, async () => {
	const { child, exited, lines, report, output } = job('cut', { MYBICOCCA_FIXTURE_PLATFORM: 'desktop' }, desktop);
	for (let i = 0; !lines().includes(`${desktop.id} open cut short`); i++) {
		if (i > 600) assert.fail(`The scenario never started: ${output()}`);
		await delay(200);
	}
	child.send({ stop: 'SIGTERM' });
	assert.equal(await exited, 143, output());
	const r = report(1);
	assert.ok(validate(r).valid);
	assert.equal(status(r, 'dies by itself'), 'failed');
	const cut = r.results.tests.filter((t: { name: string }) => t.name === 'cut short');
	assert.deepEqual(cut.map((t: { status: string; rawStatus: string }) => [t.status, t.rawStatus]), [['other', 'interrupted']]);
	assert.match(cut[0].message, /^Interrupted: the job was stopped \(SIGTERM\)/);
	assert.doesNotMatch(output(), /FAILED cut short/);
	assert.deepEqual(r.results.environment.extra.died, ['dies by itself: the fake browser died'], 'the closed browser is no death');
});

// As on macOS and Linux after GitHub's 10 s: cli/run.ts is gone, cli/screen.ts still finishes its film.
const goesAlong = process.platform === 'win32' && 'Windows ends cli/screen.ts with cli/run.ts';
test("a cancelled job's results step first waits for the suite that still runs", { timeout: 300_000, skip: goesAlong }, async () => {
	const steps = readFileSync(here('../../../../.github/actions/compatibility-results/action.yml'), 'utf8').split('\n    - name: ').slice(1);
	const [name, ...step] = steps[0].split('\n').map((l) => l.trim());
	assert.equal(name, 'Wait for the stopped suite', 'before every step that reads the results');
	assert.ok(step.includes('if: cancelled()'), 'a job that was not cancelled waits for nothing');
	const command = step.find((l) => l.startsWith('run: node '))!.slice('run: node '.length).split(' ');

	const { child, exited, lines, results, report, output } = job('hang', { MYBICOCCA_FIXTURE_PLATFORM: 'desktop' }, desktop);
	for (let i = 0; !lines().includes(`${desktop.id} open hanging`); i++) {
		if (i > 600) assert.fail(`The hanging scenario never started: ${output()}`);
		await delay(200);
	}
	child.send({ stop: 'SIGTERM' });
	while (!output().includes('the browser and the site closed')) await delay(20);
	child.kill('SIGKILL');
	await exited;
	assert.ok(!lines().includes(`${desktop.id} film finished`), 'the film is not finished yet');
	const { stdout } = await promisify(execFile)(process.execPath, command.map((word) => (word === 'results' ? results : word)), { cwd: here('../..') });
	assert.match(stdout, /The suite has ended/);
	assert.deepEqual(lines().slice(-3), [`${desktop.id} film finished`, `${desktop.id} closed`, `${desktop.id} left over ended`]);
	assert.match(JSON.stringify(report(1)), /interrupted \(SIGTERM\)/);
});
