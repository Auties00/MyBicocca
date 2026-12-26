import assert from 'node:assert/strict';
import { test } from 'node:test';
import { targets } from '../config/matrix.ts';
import { jobLabel, tally } from './jobs.ts';
import type { JobResult } from './load.ts';

const jobs = targets
	.filter((t) => /^android-30-phone-chrome-[1-3]-part/.test(t.id))
	.map((target): JobResult => ({ id: target.id, target, configurations: [], status: 'passed' }));

test("an Android emulator's configurations and their parts, one job each, are told apart before any reports", () => {
	assert.equal(jobs.length, 6);
	const labels = jobs.map(jobLabel);
	assert.equal(new Set(labels).size, 6, labels.join(' | '));
	assert.match(labels[3], /, configuration 2, part 2 of 2$/);
});

test('the parts of a target are counted as one, which passes only with all of them', () => {
	assert.deepEqual(tally(jobs), { all: 3, failed: 0, unfinished: 0, passed: 3 });
	const ended = (...statuses: JobResult['status'][]) => tally(jobs.map((j, i) => ({ ...j, status: statuses[i] ?? 'passed' })));
	assert.deepEqual(ended('passed', 'failed', 'not run', 'passed'), { all: 3, failed: 1, unfinished: 1, passed: 1 });
	assert.deepEqual(ended('cancelled', 'broken'), { all: 3, failed: 1, unfinished: 0, passed: 2 });
});
