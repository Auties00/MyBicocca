import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NeverRan, notRunLine, ScenarioOutcome, type Told } from '../contracts/outcome.ts';
import { type Ended, outcomeOf } from './outcome.ts';

const outcome = (raw: Partial<Ended>, told?: Told) => {
	const made = outcomeOf({ status: 'failed', ...raw }, { side: 'unknown', died: false, told });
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
	assert.deepEqual(made, { state: 'known', ...known, failure: { side: 'unknown', code: 'Error', says: 'no marks', died: false, findings: [{ says: 'no marks' }] } });
	assert.equal(outcome({ status: 'pending' }), undefined);
});

test('each way not to run has its words', () => {
	assert.equal(notRunLine({ why: 'deadline', at: '2026-12-30T10:00:00.000Z' }), "Not run: the job's time ran out at 2026-12-30T10:00:00.000Z (MYBICOCCA_DEADLINE), before this scenario");
	assert.match(notRunLine({ why: 'cascade', count: 6, first: 'a', ended: 'f', said: 'no zoom' }), /^Not run: the same failure of the browser's side failed 6 scenarios in a row, from "a" to "f", the last after a restart for it: no zoom$/);
});
