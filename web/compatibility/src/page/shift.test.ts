import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sessions } from './shift.ts';

describe('layout shift sessions', () => {
	const shift = (startTime: number, value: number, hadRecentInput = false) =>
		({ startTime, value, hadRecentInput, sources: [] }) as unknown as Parameters<typeof sessions>[0][number];

	test('the largest window of shifts less than 1 s apart, at most 5 s long, input excluded', () => {
		assert.deepEqual(sessions([]).value, 0);
		// Two bursts: 0.1 + 0.2 within a second, then 0.25 alone 2 s later.
		assert.equal(sessions([shift(0, 0.1), shift(900, 0.2), shift(2900, 0.25)]).value, 0.1 + 0.2);
		// A gap of a full second starts a new window.
		assert.equal(sessions([shift(0, 0.1), shift(1000, 0.1)]).value, 0.1);
		// No window is longer than 5 s, however close its shifts.
		const steady = [0, 800, 1600, 2400, 3200, 4000, 4800, 5600].map((t) => shift(t, 0.1));
		assert.ok(Math.abs(sessions(steady).value - 0.7) < 1e-9);
		// Shifts just after input do not count, nor do they join or break a window.
		assert.equal(sessions([shift(0, 0.1), shift(500, 0.5, true), shift(900, 0.1)]).value, 0.2);
		assert.equal(sessions([shift(0, 0.3), shift(900, 0.1)]).burst.length, 2);
	});
});
