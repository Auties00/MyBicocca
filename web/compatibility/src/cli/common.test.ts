import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { targets } from '../config/matrix.ts';
import { select } from '../config/selection.ts';
import { findTarget } from './common.ts';

const saved = process.env.MYBICOCCA_JOB_TARGET;
afterEach(() => {
	if (saved === undefined) delete process.env.MYBICOCCA_JOB_TARGET;
	else process.env.MYBICOCCA_JOB_TARGET = saved;
});

test('a job takes its target as its run’s matrix gave it: the small set’s parts and choice, which the full matrix has not', () => {
	const job = select(targets, 'small', '2027-01-01').targets.find((t) => t.id === 'ios-27.2-phone-2-part2');
	assert.ok(job?.only && job.part?.of === 2);
	// The job's matrix entry as GitHub's toJSON(matrix) gives it.
	process.env.MYBICOCCA_JOB_TARGET = JSON.stringify(job);
	assert.deepEqual(findTarget('ios-27.2-phone-2-part2'), job);
	// A width sweep whole, which is no target of the full matrix.
	const sweep = select(targets, 'small', '2027-01-01').targets.find((t) => t.id === 'widths-firefox')!;
	process.env.MYBICOCCA_JOB_TARGET = JSON.stringify(sweep);
	assert.deepEqual(findTarget('widths-firefox'), sweep);
});

test('a job of another target, or none given, is the matrix’s target by its id', () => {
	process.env.MYBICOCCA_JOB_TARGET = JSON.stringify(targets.find((t) => t.id === 'chrome-91'));
	assert.equal(findTarget('ubuntu-24.04-chrome').id, 'ubuntu-24.04-chrome');
	delete process.env.MYBICOCCA_JOB_TARGET;
	assert.equal(findTarget('chrome-91').only, undefined);
	assert.throws(() => findTarget('widths-firefox'), /No target is named widths-firefox/);
});

test('a job’s target that breaks the schema is refused, not taken in part', () => {
	process.env.MYBICOCCA_JOB_TARGET = JSON.stringify({ id: 'chrome-91', kind: 'old', only: '(' });
	assert.throws(() => findTarget('chrome-91'));
});
