import { describe, expect, it } from 'vitest';
import { featureOf, firstScreen, reportSettle } from './loads.ts';
import { ScreenContent } from './screenContent.ts';
import { recordingTelemetry } from './testing.ts';

function setup(enabled = () => true) {
	const recording = recordingTelemetry({ enabled, screen: 'services_exams' });
	const screens = new ScreenContent(recording.telemetry, recording.now);
	const settle = reportSettle(recording.telemetry, screens, recording.now);
	return { ...recording, screens, settle };
}

const journeys = (entries: ReturnType<ReturnType<typeof setup>['entries']>) =>
	entries.filter((entry) => entry.type === 'journey');

describe('featureOf', () => {
	it('names a query by its feature part alone', () => {
		expect(featureOf(['acct', 'uuid', 12, 'esse3.transcript.getBookingsByMatId', 345])).toBe(
			'esse3.transcript.getBookingsByMatId'
		);
	});

	it('names nothing the catalog would refuse', () => {
		expect(featureOf(['public', '-', '-', 'Some feature'])).toBeUndefined();
		expect(featureOf(['public', '-', '-', 42])).toBeUndefined();
		expect(featureOf(['k'])).toBeUndefined();
	});
});

describe('reportSettle', () => {
	it('reports a load with its feature, source, outcome and time, never its parameters', () => {
		const { settle, advance, entries } = setup();
		advance(1_000);
		settle(['acct', 'uuid', 7, 'esse3.tuitionFees.getInvoicesList', 99], {
			source: 'network',
			ms: 420,
			error: undefined,
			observed: false
		});
		expect(journeys(entries())).toEqual([
			{
				type: 'journey',
				name: 'data_load',
				ms: 420,
				attributes: {
					feature: 'esse3.tuitionFees.getInvoicesList',
					source: 'network',
					outcome: 'ok'
				}
			}
		]);
	});

	it('reports a failed load as a handled error too', () => {
		const { settle, entries } = setup();
		settle(['acct', 'uuid', 7, 'esse3.x'], {
			source: 'network',
			ms: 10,
			error: { kind: 'rejected', service: 'esse3', status: 422, message: 'Testo del server' },
			observed: false
		});
		const sent = entries();
		expect(sent).toContainEqual({
			type: 'event',
			name: 'handled_error',
			attributes: { outcome: 'rejected', service: 'esse3', screen: 'services_exams' }
		});
		expect(JSON.stringify(sent)).not.toContain('Testo');
	});

	it('skips the load of a feature the catalog would refuse, and data found in memory', () => {
		const { settle, entries } = setup();
		const done = { ms: 0, error: undefined, observed: false } as const;
		settle(['acct', 'uuid', 7, 'Not a feature'], { ...done, source: 'network' });
		settle(['acct', 'uuid', 7, 'esse3.x'], { ...done, source: 'memory' });
		expect(entries()).toEqual([]);
	});

	it('ends the screen only with data a page watches', () => {
		const { settle, screens, entries } = setup();
		screens.shown('services_exams');
		settle(['public', '-', '-', 'map.rooms'], {
			source: 'network',
			ms: 5,
			error: undefined,
			observed: false
		});
		expect(journeys(entries()).map((entry) => entry.name)).toEqual(['data_load']);
		settle(['public', '-', '-', 'map.rooms'], {
			source: 'memory',
			ms: 0,
			error: undefined,
			observed: true
		});
		expect(journeys(entries()).map((entry) => entry.name)).toEqual(['data_load', 'screen_content']);
	});

	it('ends the app start and the first content with the first calendar data', () => {
		const { settle, telemetry, advance, entries } = setup();
		telemetry.begin('app_start', {}, 0);
		telemetry.begin('first_content');
		advance(900);
		const calendar = { source: 'cache', ms: 30, error: undefined, observed: true } as const;
		settle(['acct', 'uuid', 7, 'calendar', 'lessons', '2026-12'], calendar);
		settle(['acct', 'uuid', 7, 'calendar', 'lessons', '2026-12'], {
			...calendar,
			source: 'network'
		});
		const ends = journeys(entries()).filter((entry) => entry.name !== 'data_load');
		expect(ends).toEqual([
			{
				type: 'journey',
				name: 'app_start',
				ms: 900,
				attributes: { source: 'cache', outcome: 'ok' }
			},
			{ type: 'journey', name: 'first_content', ms: 900, attributes: { outcome: 'ok' } }
		]);
	});

	it('does nothing while usage data is off', () => {
		const { settle, telemetry, entries } = setup(() => false);
		telemetry.begin('app_start', {}, 0);
		settle(['acct', 'uuid', 7, 'calendar'], {
			source: 'network',
			ms: 1,
			error: undefined,
			observed: true
		});
		expect(telemetry.isOpen('app_start')).toBe(true);
		expect(entries()).toEqual([]);
	});
});

describe('firstScreen', () => {
	it('ends the app start at the login page, and drops it for a page opened by link', () => {
		const login = setup();
		login.telemetry.begin('app_start', {}, 0);
		firstScreen(login.telemetry, 'login');
		expect(journeys(login.entries())).toEqual([
			{ type: 'journey', name: 'app_start', ms: 0, attributes: { outcome: 'ok' } }
		]);

		const linked = setup();
		linked.telemetry.begin('app_start', {}, 0);
		firstScreen(linked.telemetry, 'services_exams');
		expect(journeys(linked.entries())[0]?.attributes).toEqual({ outcome: 'cancelled' });
	});

	it('leaves the app start to the calendar data on the calendar', () => {
		const { telemetry } = setup();
		telemetry.begin('app_start', {}, 0);
		firstScreen(telemetry, 'calendar');
		expect(telemetry.isOpen('app_start')).toBe(true);
	});
});
