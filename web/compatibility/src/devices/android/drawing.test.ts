import assert from 'node:assert/strict';
import { test } from 'node:test';
import { targets } from '../../config/matrix.ts';
import type { AndroidTarget } from './browsers.ts';
import { drawing, named, ROWS, USUAL } from './drawing.ts';
import { runnerInputs } from './emulator.ts';

const android = targets.filter((t): t is AndroidTarget => t.kind === 'android');

test("the emulator of Android 9 draws the pinned Chrome through ANGLE, not the image's own, and no other device does", () => {
	for (const t of android) assert.equal(drawing(t), t.api === '28' && t.browser === 'chrome' && t.chrome !== 'image' ? 'swangle_indirect' : USUAL, t.id);
});

test('every row names a device of the matrix, and no device is named by two', () => {
	for (const row of ROWS) assert.ok(android.some((t) => named(row, t)), row.why);
	for (const t of android) assert.ok(ROWS.filter((row) => named(row, t)).length < 2, t.id);
});

test('the emulator is started as the table says', () => {
	for (const t of android) assert.deepEqual(runnerInputs(t)['emulator-options'].match(/-gpu \S+/g), [`-gpu ${drawing(t)}`], t.id);
});
