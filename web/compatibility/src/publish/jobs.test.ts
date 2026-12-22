import assert from 'node:assert/strict';
import { test } from 'node:test';
import { targets } from '../config/matrix.ts';
import { jobLabel } from './jobs.ts';
import type { JobResult } from './load.ts';

test("an Android emulator's configurations, one job each, are told apart before any reports", () => {
	const jobs = targets
		.filter((t) => /^android-30-phone-chrome-[1-3]$/.test(t.id))
		.map((target): JobResult => ({ id: target.id, target, configurations: [], status: 'failed' }));
	assert.equal(jobs.length, 3);
	const labels = jobs.map(jobLabel);
	assert.equal(new Set(labels).size, 3, labels.join(' | '));
	assert.match(labels[1], /, configuration 2$/);
});
