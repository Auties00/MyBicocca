import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CTRFReport } from 'ctrf';
import type { ScenarioEvent } from '../contracts/outcome.ts';
import { lateWords, pressedAgain, ranAgain } from './summary.ts';

/** A report of these scenarios: name, status, and what happened in each. */
const report = (...tests: [name: string, status: string, ...events: ScenarioEvent[]][]) =>
	({
		results: {
			tests: [
				...tests.map(([name, status, ...events]) => ({ name, status, duration: 1, extra: { notes: ['Asked for the mobile site'], events } })),
				{ name: 'the browser starts', status: 'passed', duration: 1 }
			]
		}
	}) as unknown as CTRFReport;

const late = (ms: number): ScenarioEvent => ({ event: 'late-word', ms });
const again = (why: Extract<ScenarioEvent, { event: 'pressed-again' }>['why']): ScenarioEvent => ({ event: 'pressed-again', why });

test('the words that came late are counted, with how long each took', () => {
	const words = report(['layer draft-discard', 'passed', late(1043)], ['flow sign-in', 'failed', late(1500), again('moved'), late(4021)]);
	assert.deepEqual(lateWords(words), ['layer draft-discard (1043 ms)', 'flow sign-in (1500 ms)', 'flow sign-in (4021 ms)']);
});

test('the presses made once more are counted, one for each, with what was lost where something was', () => {
	const presses = report(
		['layer onboarding-mensa', 'passed', again('moved')],
		['flow sign-in', 'passed', again('menu'), again('lost-finger')],
		['flow history', 'passed'],
		['layer onboarding-coffeecapp', 'passed', again('lost-click')]
	);
	assert.deepEqual(pressedAgain(presses), ['layer onboarding-mensa', 'flow sign-in', 'flow sign-in (the simulator lost the finger)', 'layer onboarding-coffeecapp (Safari lost the click)']);
});

test('the scenarios run again because the simulator stood still are named, with how long and how they ended', () => {
	const still = (stillFor: number): ScenarioEvent => ({ event: 'ran-again', stillFor });
	assert.deepEqual(ranAgain(report(['page calendar?view=week', 'passed', still(80)], ['flow sign-in', 'failed', still(95)])), [
		'page calendar?view=week (80 s, passed)',
		'flow sign-in (95 s, failed)'
	]);
});
