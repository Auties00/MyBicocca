import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bodyFactor } from '../devices/ios/versions.ts';
import { NORMAL, TEXT_LIMIT, shortOfLimit, widthGrowth } from './textLimit.ts';

test("the limit is the app's own (app.html)", () => {
	const app = readFileSync(new URL('../../../apps/consumer/src/app.html', import.meta.url), 'utf8');
	const [, largest, normal] = /if \(ios\) scale = Math\.min\((\d+), Math\.max\(\d+, Math\.round\(\(systemBody\(\) \/ 17\) \* (\d+)\)\)\) \/ \d+;/.exec(app) ?? [];
	assert.equal(Number(normal), NORMAL);
	assert.equal(Number(largest), TEXT_LIMIT * NORMAL);
});

test('text that passes the limit must end at it, its letters grown as far', () => {
	assert.equal(shortOfLimit(26, 32, 1.231), undefined);
	assert.equal(shortOfLimit(32, 32, 1), undefined);
	assert.match(shortOfLimit(26, 30, 1.154)!, /1rem is 30 px, not the app's limit of 32 px/);
	assert.match(shortOfLimit(26, 34, 1.308)!, /1rem is 34 px/);
	assert.match(shortOfLimit(26, 32, 1)!, /1\.000 times as large, 1\.231 expected/);
	assert.match(shortOfLimit(32, 32, 0.9)!, /0\.900 times as large, 1\.000 expected/);
	assert.match(shortOfLimit(26, 32, undefined)!, /no text/);
});

test('letters are compared text by text, the middle one deciding', () => {
	assert.equal(widthGrowth({ a: 10, b: 20, c: 30, gone: 5 }, { a: 12, b: 20, c: 60, new: 9 }), 1.2);
	assert.equal(widthGrowth({ a: 10 }, { b: 10 }), undefined);
});

test('the system sizes the suite asks for pass the limit where the factor does', () => {
	const passes = (factor: number) => bodyFactor(factor) >= TEXT_LIMIT;
	assert.deepEqual([1.3, 2, (23 / 17) * 1.3, (23 / 17) * 2, (28 / 17) * 1.3, (28 / 17) * 2].map(passes), [false, false, false, true, true, true]);
});
