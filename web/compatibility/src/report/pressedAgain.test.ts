import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CTRFReport } from 'ctrf';
import { pressedAgain, ranAgain } from './summary.ts';

test('the presses made once more are counted from the scenarios\u2019 notes, one per note', () => {
	const again = 'main button "Accedi con UniMiB": its click reached p "Accedi", not the control; the page had moved 120 ms before the press: pressed once more when the page held still';
	const lost = `main button "Continua": the browser cancelled the press (finger down on button "Continua", up on nothing): no click: the simulator lost the finger's lift by its own log, pressed once more (1 of at most 3 in this job)`;
	const report = {
		results: {
			tests: [
				{ name: 'layer onboarding-mensa', status: 'passed', duration: 1, extra: { notes: [again, 'Asked for the mobile site'] } },
				{ name: 'flow sign-in', status: 'passed', duration: 1, extra: { notes: [again, lost] } },
				{ name: 'flow history', status: 'passed', duration: 1, extra: { notes: ['Asked for the mobile site'] } },
				{ name: 'the browser starts', status: 'passed', duration: 1 }
			]
		}
	} as unknown as CTRFReport;
	assert.deepEqual(pressedAgain(report), ['layer onboarding-mensa', 'flow sign-in', 'flow sign-in (the simulator lost the finger)']);
});

test('the scenarios run again because the simulator stood still are named from their notes, with how long and how they ended', () => {
	const again = "ran again: the simulator stood still for 80 s (mobile: tap: XCTest gave no answer in 60 s, nor the simulator's own screenshot in 20 s: the simulator stood still); the first attempt's evidence is kept beside the second's";
	const report = {
		results: {
			tests: [
				{ name: 'page calendar?view=week', status: 'passed', duration: 1, extra: { notes: [again] } },
				{ name: 'flow sign-in', status: 'failed', duration: 1, extra: { notes: ['Asked for the mobile site', again.replace('80', '95')] } },
				{ name: 'page services', status: 'passed', duration: 1, extra: { notes: ['the page said: ran again: the simulator stood still for 5 s'] } }
			]
		}
	} as unknown as CTRFReport;
	assert.deepEqual(ranAgain(report), ['page calendar?view=week (80 s, passed)', 'flow sign-in (95 s, failed)']);
});
