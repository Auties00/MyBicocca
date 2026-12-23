import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jobsByTarget, neverRan } from '../config/groups.ts';
import { judge } from '../publish/gate.ts';
import { nextWave } from './waves.ts';
import { targets } from '../config/matrix.ts';

const groups = JSON.stringify({
	include: [
		{ group: 'iOS', 'max-parallel': 4, targets: JSON.stringify({ include: [{ id: 'ios-a', runner: 'macos-26' }, { id: 'ios-b' }, { id: 'ios-c' }] }) },
		{ group: 'macOS', 'max-parallel': 1, targets: JSON.stringify({ include: [{ id: 'mac-a' }] }) }
	]
});
const ran = (name: string, conclusion = 'failure') => ({ name, status: 'completed', conclusion, runner_name: 'GitHub Actions 1' });
const unacquired = (name: string) => ({ name, status: 'completed', conclusion: 'cancelled', runner_name: '' });

test('a job no runner took never ran; one cancelled on a runner did', () => {
	assert.equal(neverRan(unacquired('iOS / ios-a')), true);
	assert.equal(neverRan({ ...ran('iOS / ios-a'), conclusion: 'cancelled' }), false);
	assert.equal(neverRan(ran('iOS / ios-a')), false);
});

test('the next wave holds only the targets no runner took, with no more slots than targets', () => {
	const wave = JSON.parse(nextWave(groups, [ran('iOS / ios-a'), unacquired('iOS / ios-b'), unacquired('iOS / ios-c'), ran('macOS / mac-a', 'success')]));
	assert.equal(wave.include.length, 1);
	assert.equal(wave.include[0].group, 'iOS');
	assert.equal(wave.include[0]['max-parallel'], 2);
	assert.deepEqual(JSON.parse(wave.include[0].targets).include.map((t: { id: string }) => t.id), ['ios-b', 'ios-c']);
	// The fields the group workflow reads come along.
	const kept = JSON.parse(JSON.parse(nextWave(groups, [unacquired('iOS / ios-a')])).include[0].targets).include[0];
	assert.deepEqual(kept, { id: 'ios-a', runner: 'macos-26' });
	assert.equal(nextWave(groups, [ran('iOS / ios-a'), ran('iOS / ios-b'), ran('iOS / ios-c'), ran('macOS / mac-a')]), '');
	assert.equal(nextWave('', []), '');
});

test("a target's attempt that a runner took stands for it, in whatever order the waves are listed", () => {
	const taken = ran('iOS / ios-a', 'success');
	assert.equal(jobsByTarget([unacquired('iOS / ios-a'), taken]).get('ios-a'), taken);
	assert.equal(jobsByTarget([taken, unacquired('iOS / ios-a')]).get('ios-a'), taken);
});

test('a target no wave ran is not run, and fails the gate rather than passing', () => {
	const target = targets.find((t) => !t.quarantine && !t.reportOnly && t.kind === 'ios')!;
	const { verdicts, passed } = judge([target], [unacquired(`iOS / ${target.id}`), unacquired(`iOS / ${target.id}`)]);
	assert.equal(verdicts[0].outcome, 'failed');
	assert.match(verdicts[0].conclusion, /not run/);
	assert.equal(passed, false);
});
