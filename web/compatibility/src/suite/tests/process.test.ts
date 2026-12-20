// The process model end to end: src/cli/run.ts provisions once through a stand-in device module
// (fixtures/devices.ts), runs src/cli/screen.ts once per screen configuration of a three-screen
// Android target, each running src/cli/suite.ts with node:test in its own process (isolation none),
// the real start scenario and fixtures/area.ts as its suite, on the real site over two small builds.
// - The job's restarts are handed from one configuration to the next: a browser that dies once in each
//   leaves 2, then 1, then 0, written back in each one's results and said at the end.
// - A stopped job (SIGTERM; on Windows, where a signal ends a process without running its handlers,
//   the cooperative IPC stop message run.ts also takes) starts no further configuration; the one
//   running writes its report (marked interrupted), closes its browser and ends; the job ends with 143.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validate } from 'ctrf';
import { targets } from '../../config/matrix.ts';
import { makeBuilds } from '../../site/testing.ts';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const RUN = here('../../cli/run.ts');
const target = targets.find((t) => t.kind === 'android' && t.screens.length === 3)!;
const builds = makeBuilds();
after(() => builds.remove());

function job(which: string) {
	const folder = mkdtempSync(join(tmpdir(), 'suite-process-'));
	const log = join(folder, 'log');
	const results = join(folder, 'results');
	const env: NodeJS.ProcessEnv = {
		...process.env,
		MYBICOCCA_RESULTS: results,
		MYBICOCCA_TEST_DEVICES: here('./fixtures/devices.ts'),
		MYBICOCCA_TEST_SUITE: [here('../start.test.ts'), here('./fixtures/area.ts')].join(';'),
		MYBICOCCA_FIXTURE_CASE: which,
		MYBICOCCA_FIXTURE_LOG: log,
		MYBICOCCA_PROD_BUILD: builds.prod,
		MYBICOCCA_DEMO_BUILD: builds.demo,
		CI: 'false',
		GITHUB_ACTIONS: 'false'
	};
	delete env.NODE_TEST_CONTEXT;
	delete env.MYBICOCCA_ONLY;
	const child = spawn(process.execPath, [RUN, target.id], { env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
	let output = '';
	child.stdout!.on('data', (chunk) => (output += chunk));
	child.stderr!.on('data', (chunk) => (output += chunk));
	const exited = new Promise<number | null>((done) => child.on('exit', (code) => done(code)));
	const lines = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []);
	const screen = (n: number) => join(results, target.id, `screen-${n}`);
	const report = (n: number) => JSON.parse(readFileSync(join(screen(n), 'ctrf.json'), 'utf8'));
	return { child, exited, lines, screen, report, output: () => output };
}

const status = (report: { results: { tests: { name: string; status: string }[] } }, name: string) =>
	report.results.tests.find((t) => t.name === name)?.status;

test('the job hands its restarts from one configuration to the next', { timeout: 300_000 }, async () => {
	const { exited, lines, screen, report, output } = job('restarts');
	const code = await exited;
	assert.equal(code, 1, output());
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
		assert.ok(lines().includes(`screen-${n} restarted`) && lines().includes(`screen-${n} closed`), lines().join('\n'));
	}
	assert.match(output(), /0 of 3 restarts left/);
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
	assert.ok(lines().includes('screen-1 closed'), lines().join('\n'));
	assert.ok(!existsSync(screen(2)), 'the second configuration never started');
});
