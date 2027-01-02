import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CTRFReport } from 'ctrf';
import { lateWords } from './summary.ts';

test('the words that came late are counted from the scenarios\u2019 notes, with how long each took', () => {
	const late = (ms: number) => `late word: main input held "O" at first, all of "Orario" ${ms} ms after it was typed`;
	const report = {
		results: {
			tests: [
				{ name: 'layer draft-discard', status: 'passed', duration: 1, extra: { notes: [late(1043), 'Asked for the mobile site'] } },
				{ name: 'flow sign-in', status: 'failed', duration: 1, extra: { notes: [late(1500), late(4021)] } },
				{ name: 'the browser starts', status: 'passed', duration: 1 }
			]
		}
	} as unknown as CTRFReport;
	assert.deepEqual(lateWords(report), ['layer draft-discard (1043 ms)', 'flow sign-in (1500 ms)', 'flow sign-in (4021 ms)']);
});
