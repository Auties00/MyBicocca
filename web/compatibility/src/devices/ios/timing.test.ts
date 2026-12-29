import assert from 'node:assert/strict';
import { test } from 'node:test';
import { taken, timed, wait } from './timing.ts';

test('the time of each kind of work is counted until it is taken, then starts again', async () => {
	taken();
	// Node's timer may fire up to 1 ms early by the clock that counts here.
	await wait(20);
	await timed('screenshots', async () => wait(5));
	const first = taken();
	assert.equal(first.waits.calls, 2);
	assert.ok(first.waits.ms >= 19);
	assert.equal(first.screenshots.calls, 1);
	assert.ok(first.screenshots.ms >= 4);
	assert.deepEqual(taken().waits, { ms: 0, calls: 0 });
	// Work that fails is counted too.
	await assert.rejects(timed('markers', () => Promise.reject(Error('none'))));
	assert.equal(taken().markers.calls, 1);
});
