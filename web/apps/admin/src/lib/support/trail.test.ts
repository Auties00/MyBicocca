import type { Step } from '@mybicocca/lab-server/protocol';
import { EVENTS, JOURNEYS, OUTCOMES, SERVICES, VITALS } from '@mybicocca/telemetry/catalog';
import { expect, test } from 'vitest';
import { outcomeText, serviceUse } from '#lib/app/words.ts';
import { atDepth, batches, describe, isProblem } from './trail.ts';

const step = (type: string, name: string, about: Step['about'] = {}, more: Partial<Step> = {}) =>
	({ atMs: 0, type, name, platform: 'android', app: '1', value: 1234, about, ...more }) as Step;

test('steps are told in words', () => {
	const words = (s: Step) => Object.values(describe(s)).filter(Boolean).join(' | ');
	expect(
		[
			step('event', 'screen_view', { screen: 'services_exams' }),
			step('journey', 'exam_book', { outcome: 'ok' }),
			step('journey', 'app_start', { outcome: 'ok', source: 'cache' }),
			step('journey', 'request', { outcome: 'timeout', service: 'esse3' }),
			step('event', 'handled_error', { outcome: 'decode', service: 'mensa', screen: 'mensa' }),
			step('event', 'handled_error', { outcome: 'unknown', service: 'none' }),
			step('event', 'uncaught_error', { error_name: 'TypeError', screen: 'exams' }),
			step('vital', 'cls', {}, { value: 0.123 })
		].map(words)
	).toEqual([
		'Opened Exams',
		'Booking an exam | 1.2 s',
		'Opening the app | 1.2 s from what was saved',
		'Request to ESSE3 | got no answer in time, after 1.2 s',
		"Error at Mensa | got an answer the app can't read, on Mensa",
		'Error | failed for an unknown reason',
		'The page broke: TypeError | on Exams',
		'How much the page jumped | 0.12'
	]);
});

test('whatever the apps may send has words', () => {
	const about = { screen: 'x', service: 'esse3', feature: 'esse3.x', error_name: 'E' };
	const all = [
		...JOURNEYS.map((name) => step('journey', name, about)),
		...EVENTS.map((name) => step('event', name, about)),
		...VITALS.map((name) => step('vital', name))
	];
	for (const one of all) expect(describe(one).what, one.name).not.toMatch(/_|undefined/);
	for (const outcome of OUTCOMES) expect(outcomeText(outcome)).not.toBe(outcome.replace('_', ' '));
	expect(SERVICES.filter((s) => s !== 'none' && !serviceUse(s))).toEqual([]);
});

test('the main steps leave out what goes on behind them, unless it failed', () => {
	const steps = [
		step('event', 'screen_view'),
		step('journey', 'request', { outcome: 'ok' }),
		step('journey', 'request', { outcome: 'unavailable' }),
		step('journey', 'exam_book', { outcome: 'cancelled' }),
		step('vital', 'lcp')
	];
	expect(atDepth(steps, 'story')).toEqual([steps[0], steps[2], steps[3]]);
	expect(atDepth(steps, 'problems')).toEqual([steps[2]]);
	expect(atDepth(steps, 'all')).toEqual(steps);
	expect(steps.map(isProblem)).toEqual([false, false, true, false, false]);
});

test('steps of the same minute stand together', () => {
	const at = [125_000, 121_000, 119_000].map((atMs) => step('event', 'screen_view', {}, { atMs }));
	expect(batches(at).map((b) => b.steps.length)).toEqual([2, 1]);
});
