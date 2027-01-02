import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NeverRan, notRunLine, ScenarioOutcome, type Told } from '../contracts/outcome.ts';
import { DeviceDied } from '../devices/device.ts';
import { type Ended, outcomeOf } from './outcome.ts';

const outcome = (raw: Partial<Ended>, told?: Told, died = false) => {
	const made = outcomeOf({ status: 'failed', ...raw }, { died, told });
	return made && ScenarioOutcome.parse(made);
};

test('a scenario that never ran is told from one that failed by its error, not by its words', () => {
	const cause = { why: 'restarts-spent', says: 'The browser keeps dying' } as const;
	const never = new NeverRan(cause);
	assert.equal(never.message, 'Not run: The browser keeps dying');
	assert.deepEqual(outcome({ error: never, message: never.message }), { state: 'not-run', cause });
	assert.deepEqual(outcome({ error: Error('wrapped', { cause: never }) }), { state: 'not-run', cause });
	assert.equal(outcome({ error: Error(never.message), message: never.message })?.state, 'failed');
});

test('a known red keeps its own failure apart from why it is known', () => {
	const known = { until: '2027-01-31', reason: 'a reason', run: '1' };
	const told: Told = { events: [], findings: [{ says: 'no marks' }], known };
	const made = outcome({ status: 'pending', message: 'Known red until 2027-01-31 (failed: no marks)', said: 'no marks' }, told);
	assert.deepEqual(made, { state: 'known', ...known, failure: { side: 'product', code: 'Error', says: 'no marks', died: false, findings: [{ says: 'no marks' }] } });
	assert.equal(outcome({ status: 'pending' }), undefined);
});

test('each way not to run has its words', () => {
	assert.equal(notRunLine({ why: 'deadline', at: '2026-12-30T10:00:00.000Z' }), "Not run: the job's time ran out at 2026-12-30T10:00:00.000Z (MYBICOCCA_DEADLINE), before this scenario");
	assert.match(notRunLine({ why: 'cascade', count: 6, first: 'a', ended: 'f', said: 'no zoom' }), /^Not run: the same failure of the browser's side failed 6 scenarios in a row, from "a" to "f", the last after a restart for it: no zoom$/);
});

test('what a check found wrong in the app stays the app\u2019s, whatever ended the scenario after it', () => {
	const lost = new DeviceDied('invalid session id');
	const side = (findings: Told['findings'], error: Error = lost, endedBy?: Error, died = true) => {
		const made = outcome({ error }, { events: [], findings, endedBy }, died);
		return made?.state === 'failed' && made.failure.side;
	};
	assert.equal(side([]), 'infrastructure');
	assert.equal(side([{ says: 'the page overflows' }]), 'product');
	assert.equal(side([{ says: 'adb: device offline', machine: true }], Error('adb: device offline')), 'infrastructure');
	const offline = { says: 'adb: device offline', machine: true } as const;
	assert.equal(side([offline, { says: 'the page overflows' }]), 'product');
	// A check the machine failed hides nothing that ended the scenario after it.
	const both = Error('adb: device offline || no PIN sheet');
	assert.equal(side([offline], both, Error('no PIN sheet'), false), 'product');
	assert.equal(side([offline], both, Error('It took too long'), true), 'unknown', 'given up, and the browser started again');
	assert.equal(side([offline], both, lost), 'infrastructure');
});
