import assert from 'node:assert/strict';
import { test } from 'node:test';
import { targets } from '../config/matrix.ts';
import { findTarget } from './common.ts';

test('a target is found by its job’s name, and by its own where it runs in parts', () => {
	assert.equal(findTarget('chrome-91').id, 'chrome-91');
	assert.deepEqual(findTarget('ios-27.2-phone-2-part2').part, { index: 2, of: 3 });
	const all = findTarget('ios-27.2-phone-2');
	assert.ok(all.id === 'ios-27.2-phone-2' && all.part === undefined && targets.some((t) => t.id === 'ios-27.2-phone-2-part1'));
	assert.throws(() => findTarget('widths-chrome'), /No target is named widths-chrome; did you mean widths-chrome-0/);
});
