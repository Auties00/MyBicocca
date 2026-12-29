import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jobsByTarget } from '../config/groups.ts';
import { provider } from '../config/runners.ts';
import { judge } from '../publish/gate.ts';
import { nextWave, withLost } from './waves.ts';
import { targets } from '../config/matrix.ts';

const groups = JSON.stringify({
	include: [
		{ group: 'iOS and macOS', 'max-parallel': 5, targets: JSON.stringify({ include: [{ id: 'ios-a', runner: 'macos-26' }, { id: 'ios-b' }, { id: 'ios-c' }, { id: 'mac-a' }] }) }
	]
});
const ran = (name: string, conclusion = 'failure') => ({ name, status: 'completed', conclusion, runner_name: 'GitHub Actions 1' });
const unacquired = (name: string) => ({ name, status: 'completed', conclusion: 'cancelled', runner_name: '' });

test('a job no runner took never ran; one cancelled on a runner did', () => {
	assert.equal(provider.neverRan(unacquired('iOS and macOS / ios-a')), true);
	assert.equal(provider.neverRan({ ...ran('iOS and macOS / ios-a'), conclusion: 'cancelled' }), false);
	assert.equal(provider.neverRan(ran('iOS and macOS / ios-a')), false);
});

test('the next wave holds only the targets no runner took, with no more slots than targets', () => {
	const wave = JSON.parse(nextWave(groups, [ran('iOS and macOS / ios-a'), unacquired('iOS and macOS / ios-b'), unacquired('iOS and macOS / ios-c'), ran('iOS and macOS / mac-a', 'success')]));
	assert.equal(wave.include.length, 1);
	assert.equal(wave.include[0].group, 'iOS and macOS');
	assert.equal(wave.include[0]['max-parallel'], 2);
	assert.deepEqual(JSON.parse(wave.include[0].targets).include.map((t: { id: string }) => t.id), ['ios-b', 'ios-c']);
	// The fields the group workflow reads come along.
	const kept = JSON.parse(JSON.parse(nextWave(groups, [unacquired('iOS and macOS / ios-a')])).include[0].targets).include[0];
	assert.deepEqual(kept, { id: 'ios-a', runner: 'macos-26' });
	assert.equal(nextWave(groups, [ran('iOS and macOS / ios-a'), ran('iOS and macOS / ios-b'), ran('iOS and macOS / ios-c'), ran('iOS and macOS / mac-a')]), '');
	assert.equal(nextWave('', []), '');
});

test("a target's attempt that a runner took stands for it, in whatever order the waves are listed", () => {
	const taken = ran('iOS and macOS / ios-a', 'success');
	assert.equal(jobsByTarget([unacquired('iOS and macOS / ios-a'), taken]).get('ios-a'), taken);
	assert.equal(jobsByTarget([taken, unacquired('iOS and macOS / ios-a')]).get('ios-a'), taken);
});

test('a target no wave ran is not run, and fails the gate rather than passing', () => {
	const target = targets.find((t) => !t.quarantine && !t.reportOnly && t.kind === 'ios')!;
	const { verdicts, passed } = judge([target], [unacquired(`iOS and macOS / ${target.id}`), unacquired(`iOS and macOS / ${target.id}`)]);
	assert.equal(verdicts[0].outcome, 'failed');
	assert.match(verdicts[0].conclusion, /not run/);
	assert.equal(passed, false);
});

test('a target whose runner GitHub lost runs again in the next wave; one that ran and failed does not', () => {
	const lost = { ...ran('iOS and macOS / ios-a'), lost: true };
	const wave = JSON.parse(nextWave(groups, [lost, ran('iOS and macOS / ios-b'), ran('iOS and macOS / ios-c'), ran('iOS and macOS / mac-a')]));
	assert.deepEqual(JSON.parse(wave.include[0].targets).include.map((t: { id: string }) => t.id), ['ios-a']);
	assert.equal(nextWave(groups, [ran('iOS and macOS / ios-a'), ran('iOS and macOS / ios-b'), ran('iOS and macOS / ios-c'), ran('iOS and macOS / mac-a')]), '');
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
	const android = { name: 'Run the target on its emulator', conclusion: 'skipped' };
	const ended = { ...ran('iOS and macOS / ios-a'), id: 1, steps: [android, { name: 'Run the target', conclusion: 'failure' }, { name: 'Run ./.github/actions/compatibility-results', conclusion: null }] };
	const cut = { ...ran('iOS and macOS / ios-b'), id: 2, steps: [android, { name: 'Run the target', conclusion: null }] };
	const early = { ...ran('iOS and macOS / ios-c'), id: 3, steps: [android, { name: 'Cache Appium', conclusion: null }] };
	const jobs = await withLost(gh, [ended, cut, early]);
	assert.deepEqual(jobs.map((j) => j.lost), [undefined, true, true]);
	assert.deepEqual(asked, ['/repos/o/r/check-runs/2/annotations', '/repos/o/r/check-runs/3/annotations'], 'the ended one is not even asked about');
	const wave = JSON.parse(nextWave(groups, [...jobs, ran('iOS and macOS / mac-a')]));
	assert.deepEqual(JSON.parse(wave.include[0].targets).include.map((t: { id: string }) => t.id), ['ios-b', 'ios-c']);
});
