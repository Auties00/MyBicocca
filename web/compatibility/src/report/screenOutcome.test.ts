import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { JobOutcome, stateOf } from '../contracts/job.ts';
import { screenOutcome } from './screenOutcome.ts';

const folder = mkdtempSync(join(tmpdir(), 'outcome-'));
const never = { outcome: { state: 'not-run', cause: { why: 'no-browser', says: 'no socket' } } };
/** What is said of a report with these scenarios (their status, or all of one). */
const of = (tests: (string | object)[], extra: object = { ended: 2, lost: [] }, into = folder) => {
	const file = join(into, 'ctrf.json');
	mkdirSync(into, { recursive: true });
	writeFileSync(file, JSON.stringify({ results: { tests: tests.map((t, i) => ({ name: `scenario ${i + 1}`, ...(typeof t === 'string' ? { status: t } : t) })), environment: { extra } } }));
	return screenOutcome(file);
};

test('a configuration passed only where every scenario it registered has a result and none failed', () => {
	assert.deepEqual(of(['passed', 'skipped', 'pending']), { state: 'passed', ran: 2, skipped: 1 });
	assert.deepEqual(of(['passed', 'failed']), { state: 'failed', ran: 2, skipped: 0, failed: 1, left: 0, lost: [] });
	assert.deepEqual(of(['passed'], { ended: 2, lost: ['flow history'] }), { state: 'failed', ran: 1, skipped: 0, failed: 0, left: 0, lost: ['flow history'] });
	assert.deepEqual(of([]), { state: 'failed', ran: 0, skipped: 0, failed: 0, left: 0, lost: [] }, 'nothing ran');
	assert.deepEqual(of(['failed', { status: 'failed', extra: never }]), { state: 'failed', ran: 1, skipped: 0, failed: 2, left: 0, lost: [] }, 'one never ran');
});

test('what earlier waves told counts with it, and what it leaves to the next is said', () => {
	const own = join(folder, 'waves');
	const start = { name: 'the browser starts', status: 'passed' };
	of([start, { name: 'told', status: 'failed' }], undefined, join(own, 'wave-1'));
	assert.deepEqual(of([start, 'passed'], undefined, own), { state: 'failed', ran: 3, skipped: 0, failed: 1, left: 0, lost: [] }, 'a failure told before stays one');
	of([start, { name: 'told', status: 'passed' }], undefined, join(own, 'wave-1'));
	assert.deepEqual(of([start, 'passed'], undefined, own), { state: 'passed', ran: 3, skipped: 0 });
	assert.deepEqual(of([start, 'passed', { status: 'failed', extra: { ...never, left: true } }], undefined, own), { state: 'failed', ran: 3, skipped: 0, failed: 1, left: 1, lost: [] });
});

test('one that did not come to its end is no verdict, and says why', () => {
	assert.deepEqual(screenOutcome(join(folder, 'none.json')), { state: 'stopped', why: 'no-report', ran: 0, skipped: 0, failed: 0 });
	assert.deepEqual(of(['passed', 'failed'], {}), { state: 'stopped', why: 'not-ended', ran: 2, skipped: 0, failed: 1 });
	assert.deepEqual(of(['passed', 'other']), { state: 'stopped', why: 'interrupted', ran: 1, skipped: 0, failed: 0 });
	writeFileSync(join(folder, 'half.json'), '{"results":{"te');
	assert.deepEqual(screenOutcome(join(folder, 'half.json')), { state: 'stopped', why: 'unreadable', ran: 0, skipped: 0, failed: 0 });
});

test('a job is what its worst configuration is', () => {
	const [passed, failed, stopped] = [of(['passed']), of(['failed']), of(['passed'], {})];
	assert.equal(stateOf({ screens: [passed, passed] }), 'passed');
	assert.equal(stateOf({ screens: [passed, failed] }), 'failed');
	assert.equal(stateOf({ screens: [failed, stopped, passed] }), 'stopped');
	assert.throws(() => JobOutcome.parse({ version: 1, job: { target: 'a' }, screens: [] }), 'a job without a configuration says nothing');
});
