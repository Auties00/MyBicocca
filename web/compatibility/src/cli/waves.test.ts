import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CHECKS_LEFT_STEP, type Group, SETUP_STOPPED_STEP, SUITE_STEP, jobsByTarget } from '../config/groups.ts';
import type { Plan } from '../config/plan.ts';
import { provider } from '../config/runners.ts';
import { Target } from '../config/schema.ts';
import { judge } from '../publish/gate.ts';
import { LEAST, atOnce, nextWave, withLost } from './waves.ts';
import { targets } from '../config/matrix.ts';

const MACS: Group = 'iOS and macOS';
const target = (id: string) => Target.parse({ kind: 'desktop', id, runner: 'macos-26', browser: 'safari' });
const groups: Plan[] = [{ group: MACS, maxParallel: 50, targets: ['ios-a', 'ios-b', 'ios-c', 'mac-a'].map(target) }];
const idsOf = (wave: Plan[]) => wave.map((p) => [p.group, p.targets.map((t) => t.id), p.maxParallel]);
const ran = (name: string, conclusion = 'failure') => ({ name, status: 'completed', conclusion, runner_name: 'GitHub Actions 1' });
const unacquired = (name: string) => ({ name, status: 'completed', conclusion: 'cancelled', runner_name: '' });

test('a job no runner took never ran; one cancelled on a runner did', () => {
	assert.equal(provider.neverRan(unacquired('iOS and macOS / ios-a')), true);
	assert.equal(provider.neverRan({ ...ran('iOS and macOS / ios-a'), conclusion: 'cancelled' }), false);
	assert.equal(provider.neverRan(ran('iOS and macOS / ios-a')), false);
});

test('the next wave holds only the targets no runner took, with no more slots than targets', () => {
	const wave = nextWave(groups, [ran('iOS and macOS / ios-a'), unacquired('iOS and macOS / ios-b'), unacquired('iOS and macOS / ios-c'), ran('iOS and macOS / mac-a', 'success')]);
	assert.deepEqual(idsOf(wave), [[MACS, ['ios-b', 'ios-c'], 2]]);
	assert.deepEqual(nextWave(groups, ['ios-a', 'ios-b', 'ios-c', 'mac-a'].map((id) => ran(`iOS and macOS / ${id}`))), []);
	assert.deepEqual(idsOf(nextWave(groups, [])), [[MACS, ['ios-a', 'ios-b', 'ios-c', 'mac-a'], 4]], 'targets no job was made for');
});

test("a target's attempt that a runner took stands for it, in whatever order the waves are listed", () => {
	const taken = ran('iOS and macOS / ios-a', 'success');
	assert.equal(jobsByTarget([unacquired('iOS and macOS / ios-a'), taken]).get('ios-a'), taken);
	assert.equal(jobsByTarget([taken, unacquired('iOS and macOS / ios-a')]).get('ios-a'), taken);
});

test('a target no wave ran is not run, and fails the gate rather than passing', () => {
	const one = targets.find((t) => !t.quarantine && !t.reportOnly && t.kind === 'ios')!;
	const { verdicts, passed } = judge([one], [unacquired(`iOS and macOS / ${one.id}`), unacquired(`iOS and macOS / ${one.id}`)]);
	assert.equal(verdicts[0].outcome, 'failed');
	assert.match(verdicts[0].conclusion, /not run/);
	assert.equal(passed, false);
});

test('a target whose runner GitHub lost runs again in the next wave; one that ran and failed does not', () => {
	const lost = { ...ran('iOS and macOS / ios-a'), lost: true };
	assert.deepEqual(idsOf(nextWave(groups, [lost, ran('iOS and macOS / ios-b'), ran('iOS and macOS / ios-c'), ran('iOS and macOS / mac-a')])), [[MACS, ['ios-a'], 1]]);
	assert.deepEqual(nextWave(groups, [ran('iOS and macOS / ios-a'), ran('iOS and macOS / ios-b'), ran('iOS and macOS / ios-c'), ran('iOS and macOS / mac-a')]), []);
});

test("a target's later attempt stands for it over one whose runner was lost, in whatever order listed", () => {
	const lost = { ...ran('iOS and macOS / ios-a'), id: 10, lost: true };
	const again = { ...ran('iOS and macOS / ios-a', 'success'), id: 20 };
	assert.equal(jobsByTarget([lost, again]).get('ios-a'), again);
	assert.equal(jobsByTarget([again, lost]).get('ios-a'), again);
	// Where no one asked whether a runner was lost (the gate, the report), the later wave's stands.
	const first = { ...ran('iOS and macOS / ios-a'), id: 10 };
	assert.equal(jobsByTarget([again, first]).get('ios-a'), again);
	assert.equal(jobsByTarget([first, again]).get('ios-a'), again);
	assert.equal(jobsByTarget([unacquired('iOS and macOS / ios-a'), lost]).get('ios-a'), lost);
});

test("a lost runner is told by GitHub's annotation on the job, asked only of a target's failed job with a runner", async () => {
	const asked: string[] = [];
	const gh = {
		repository: 'o/r',
		get: (async (path: string) => {
			asked.push(path);
			return path.includes('/1/')
				? [{ message: 'The hosted runner lost communication with the server. Anything in your workflow that terminates the runner process, starves it for CPU/Memory, or blocks its network access can cause this error.' }]
				: [{ message: 'Process completed with exit code 1.' }];
		}) as never
	};
	const jobs = await withLost(gh, [
		{ ...ran('iOS and macOS / ios-a'), id: 1 },
		{ ...ran('iOS and macOS / ios-b'), id: 2 },
		{ ...ran('iOS and macOS / ios-c', 'success'), id: 3 },
		{ ...unacquired('iOS and macOS / mac-a'), id: 4 },
		{ ...ran('Web app touched'), id: 5 }
	]);
	assert.deepEqual(jobs.map((j) => j.lost), [true, false, undefined, undefined, undefined]);
	assert.deepEqual(asked, ['/repos/o/r/check-runs/1/annotations', '/repos/o/r/check-runs/2/annotations']);
});

test('a job whose suite ended before its runner was lost keeps its verdict: never run again', async () => {
	const asked: string[] = [];
	const lost = { message: 'The hosted runner lost communication with the server. Anything in your workflow that terminates the runner process, starves it for CPU/Memory, or blocks its network access can cause this error.' };
	const gh = { repository: 'o/r', get: (async (path: string) => (asked.push(path), [lost])) as never };
	// As GitHub lists them: an iOS job's Android step is skipped, which is no verdict.
	const android = { name: `${SUITE_STEP} on its emulator`, conclusion: 'skipped' };
	const ended = { ...ran('iOS and macOS / ios-a'), id: 1, steps: [android, { name: SUITE_STEP, conclusion: 'failure' }, { name: 'Run ./.github/actions/compatibility-results', conclusion: null }] };
	const cut = { ...ran('iOS and macOS / ios-b'), id: 2, steps: [android, { name: SUITE_STEP, conclusion: null }] };
	const early = { ...ran('iOS and macOS / ios-c'), id: 3, steps: [android, { name: 'Cache Appium', conclusion: null }] };
	const jobs = await withLost(gh, [ended, cut, early]);
	assert.deepEqual(jobs.map((j) => j.lost), [undefined, true, true]);
	assert.deepEqual(asked, ['/repos/o/r/check-runs/2/annotations', '/repos/o/r/check-runs/3/annotations'], 'the ended one is not even asked about');
	assert.deepEqual(idsOf(nextWave(groups, [...jobs, ran('iOS and macOS / mac-a')])), [[MACS, ['ios-b', 'ios-c'], 2]]);
});

test('a job cancelled on its runner before its suite ended runs again; one whose suite had ended keeps its verdict', async () => {
	const gh = { repository: 'o/r', get: (async () => assert.fail('the job itself says it')) as never };
	const cancelled = (id: number, target: string, suite: string) => ({ ...ran(`iOS and macOS / ${target}`, 'cancelled'), id, steps: [{ name: SUITE_STEP, conclusion: suite }] });
	const jobs = await withLost(gh, [cancelled(1, 'ios-a', 'cancelled'), cancelled(2, 'ios-b', 'success'), { ...ran('Web app touched', 'cancelled'), id: 3 }]);
	assert.deepEqual(jobs.map((j) => j.lost), [true, undefined, undefined]);
	assert.deepEqual(idsOf(nextWave(groups, [...jobs, ran('iOS and macOS / ios-c'), ran('iOS and macOS / mac-a')])), [[MACS, ['ios-a'], 1]]);
});

test('a job whose machine never got ready runs again, whether the suite’s step came to an end or not', async () => {
	const gh = { repository: 'o/r', get: (async () => assert.fail('GitHub’s list of the steps says it')) as never };
	const stopped = { name: SETUP_STOPPED_STEP, conclusion: 'failure' };
	const within = { ...ran('iOS and macOS / ios-a'), id: 1, steps: [{ name: SUITE_STEP, conclusion: 'failure' }, stopped] };
	const before = { ...ran('iOS and macOS / ios-b'), id: 2, steps: [{ name: SUITE_STEP, conclusion: 'skipped' }, stopped] };
	const red = { ...ran('iOS and macOS / ios-c'), id: 3, steps: [{ name: SUITE_STEP, conclusion: 'failure' }, { ...stopped, conclusion: 'skipped' }] };
	const jobs = await withLost(gh, [within, before, red]);
	assert.deepEqual(jobs.map((j) => j.lost), [true, true, undefined]);
	assert.deepEqual(idsOf(nextWave(groups, [...jobs, ran('iOS and macOS / mac-a')])), [[MACS, ['ios-a', 'ios-b'], 2]]);
});

test('a job that left checks runs again, told of the others, whatever became of a later wave’s', async () => {
	const gh = { repository: 'o/r', get: (async () => assert.fail('GitHub’s list of the steps says it')) as never };
	const failed = (id: number, target: string, step: string) => ({ ...ran(`iOS and macOS / ${target}`), id, steps: [{ name: SUITE_STEP, conclusion: 'failure' }, { name: step, conclusion: 'failure' }] });
	const jobs = await withLost(gh, [failed(1, 'ios-a', CHECKS_LEFT_STEP), failed(2, 'ios-b', SETUP_STOPPED_STEP), failed(3, 'ios-a', SETUP_STOPPED_STEP), ran('iOS and macOS / ios-c'), ran('iOS and macOS / mac-a')]);
	const [{ targets: again }] = nextWave(groups, jobs);
	assert.deepEqual(again.map((t) => [t.id, 'told' in t]), [['ios-a', true], ['ios-b', false]]);
	assert.deepEqual(nextWave(groups, [...jobs, { ...ran('iOS and macOS / ios-a'), id: 4 }, { ...ran('iOS and macOS / ios-b'), id: 5 }]), []);
});

test('after Macs GitHub had none of, a wave asks for no more at once than ran together; after a lost one alone, for as many as the plan has', () => {
	const at = (minutes: number) => new Date(Date.UTC(2026, 11, 30) + minutes * 60_000).toISOString();
	const many = Array.from({ length: 40 }, (_, i) => `ios-${i}`);
	const plans: Plan[] = [{ group: MACS, maxParallel: 50, targets: many.map(target) }];
	// Eight at a time for an hour each, the second eight right after the first.
	const done = many.slice(0, 16).map((id, i) => ({ ...ran(`iOS and macOS / ${id}`), started_at: at(i < 8 ? 0 : 60), completed_at: at(i < 8 ? 60 : 120) }));
	const refused = many.slice(16).map((id) => ({ ...unacquired(`iOS and macOS / ${id}`), started_at: at(0), completed_at: at(30) }));
	assert.equal(atOnce(MACS, [...done, ...refused]), 8);
	assert.deepEqual(idsOf(nextWave(plans, [...done, ...refused])), [[MACS, many.slice(16), 8]]);
	assert.equal(nextWave(plans, many.map((id) => unacquired(`iOS and macOS / ${id}`)))[0]!.maxParallel, LEAST);
	assert.equal(nextWave(plans, many.map((id) => ({ ...ran(`iOS and macOS / ${id}`), lost: true })))[0]!.maxParallel, 40);
});

test("where a Mac's setup stopped the simulators are ended first, for a minute at most, and no results are made", () => {
	const group = readFileSync(new URL('../../../../.github/workflows/web-compatibility-group.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
	const steps = group.split(/\n      - /).slice(1).map((step) => step.replace(/\n      #.*/g, '').trimEnd());
	const at = (begins: string) => steps.findIndex((step) => step.startsWith(begins));
	const end = at('name: End the simulators');
	assert.equal(at(`name: ${SETUP_STOPPED_STEP}`), end + 1, 'right before the step that says why');
	assert.ok(steps[end - 1]!.startsWith(`name: ${SUITE_STEP}`), 'and right after the suite');
	assert.equal(steps[end], "name: End the simulators\n        if: matrix.kind == 'ios' && failure() && env.MYBICOCCA_SETUP_STOPPED != ''\n        timeout-minutes: 1\n        continue-on-error: true\n        run: sh src/devices/ios/end-simulators.sh");
	assert.ok(readFileSync(new URL('../devices/ios/end-simulators.sh', import.meta.url), 'utf8').startsWith('#!/bin/sh\n'));
	// A skipped step is one whose setup held: a red suite, one cancelled, and a green one keep their results. So does a
	// job that was given an earlier wave's: the report leaves out what is older than the target's newest job.
	const results = steps.find((step) => step.includes('uses: ./.github/actions/compatibility-results'))!;
	assert.ok(results.startsWith("if: always() && (runner.os != 'macOS' || steps.stopped.outcome == 'skipped' || matrix.told)\n"), results);
});

test('the workflow names the steps that run the suite as the verdict of a lost machine is told by', () => {
	const group = readFileSync(new URL('../../../../.github/workflows/web-compatibility-group.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
	const steps = group.split(/\n      - /).slice(1).filter((step) => step.includes('node src/cli/run.ts '));
	assert.equal(steps.length, 2, 'the emulator’s and the others’');
	for (const step of steps) assert.ok(step.startsWith(`name: ${SUITE_STEP}`), step.split('\n')[0]);
	const after = group.slice(group.lastIndexOf('node src/cli/run.ts '));
	assert.ok(after.includes(`- name: ${SETUP_STOPPED_STEP}\n        id: stopped\n        if: failure() && (env.MYBICOCCA_SETUP_STOPPED != '' || steps.setup.outcome == 'failure' || steps.host.outcome == 'failure' || (steps.on-emulator.outcome == 'failure' && env.MYBICOCCA_EMULATOR_UP == ''))\n`), 'and the one that says the machine never got ready, after them');
	assert.ok(after.includes(`- name: ${CHECKS_LEFT_STEP}\n        if: failure() && env.MYBICOCCA_CHECKS_LEFT != ''\n`), 'and the one that says checks are left');
	for (const [id, action] of [['setup', 'compatibility-setup'], ['host', 'android-host']]) assert.match(group, new RegExp(`\\n      - id: ${id}\\n(        if: .*\\n)?        uses: \\./\\.github/actions/${action}\\n`), 'what readies the machine is no part of the suite');
	const [told] = group.slice(group.indexOf('- id: told\n')).split('\n\n');
	assert.ok(!told.includes('continue-on-error'), 'nothing runs without what an earlier wave told');
	assert.match(told, /if: failure\(\) && steps\.told\.outcome == 'failure'\n +run: echo "MYBICOCCA_SETUP_STOPPED=/);
	const emulator = steps.find((step) => step.includes('android-emulator-runner@'))!;
	assert.match(emulator, /\n        id: on-emulator\n/);
	assert.match(emulator, /\n          script: echo MYBICOCCA_EMULATOR_UP=1 >> "\$GITHUB_ENV"; sh /, 'its script says first of all that it began, before anything can fail');
});
