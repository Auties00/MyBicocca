import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { leftOver, takeTold, told, toldPassed } from './told.ts';

const dir = mkdtempSync(join(tmpdir(), 'told-'));
after(() => rmSync(dir, { recursive: true, force: true }));

/** A wave's results: its checks by name, passed (true), failed (false) or left (undefined). */
function wave(name: string, checks: Record<string, boolean | undefined>, from?: string) {
	const results = join(dir, name);
	if (from) takeTold(from, results);
	mkdirSync(results, { recursive: true });
	const tests = Object.entries(checks).map(([name, passed]) => ({ name, status: passed ? 'passed' : 'failed', duration: 1, extra: passed === undefined ? { left: true } : {} }));
	const failed = tests.filter((t) => t.status === 'failed').length;
	writeFileSync(join(results, 'ctrf.json'), JSON.stringify({ results: { summary: { tests: tests.length, passed: tests.length - failed, failed, other: 0, start: 1, stop: 2 }, tests, errors: [{ message: 'why' }], environment: { extra: { ended: 2, screen: 'Light' } } } }));
	return results;
}

test('what each wave told is kept through the next ones, and what it left is not', () => {
	const first = wave('first', { a: true, b: undefined, c: undefined, d: undefined });
	assert.equal(leftOver(first), '3 of 4 checks are left. why');
	const second = wave('second', { b: true, c: undefined, d: undefined }, first);
	assert.deepEqual([[...told(second)], toldPassed(second)], [['a'], true]);
	// The third wave's browser never started: it leaves what it was given.
	const third = wave('third', { start: undefined, c: undefined, d: undefined }, second);
	assert.equal(leftOver(third), undefined);
	const fourth = join(dir, 'fourth');
	takeTold(third, fourth);
	assert.deepEqual([[...told(fourth)].sort(), toldPassed(fourth), leftOver(fourth)], [['a', 'b'], true, undefined]);
	assert.deepEqual(readdirSync(fourth).sort(), ['wave-1', 'wave-2'], 'none for the third, which told nothing');
	const kept = JSON.parse(readFileSync(join(fourth, 'wave-2/ctrf.json'), 'utf8')).results;
	assert.deepEqual([kept.summary.failed, kept.errors, kept.environment.extra.screen], [0, undefined, 'Light, wave 2']);
});

test('a failure told by an earlier wave stays one; without earlier results there is nothing told', () => {
	const next = wave('next', { b: true }, wave('red', { a: false, b: undefined }));
	assert.deepEqual([[...told(next)], toldPassed(next), leftOver(next)], [['a'], false, undefined]);
	const alone = wave('alone', { a: true }, join(dir, 'nothing'));
	assert.deepEqual([[...told(alone)], toldPassed(alone)], [[], true]);
});
