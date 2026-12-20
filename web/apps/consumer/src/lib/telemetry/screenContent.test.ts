import { describe, expect, it } from 'vitest';
import { ScreenContent } from './screenContent.ts';
import { recordingTelemetry } from './testing.ts';

function setup() {
	const recording = recordingTelemetry();
	const screens = new ScreenContent(recording.telemetry, recording.now);
	return { ...recording, screens };
}

describe('ScreenContent', () => {
	it('times the first screen from the page start to its first data', () => {
		const { screens, advance, entries } = setup();
		advance(300);
		screens.shown('calendar');
		advance(200);
		screens.settled('cache', 'ok');
		screens.settled('network', 'ok');
		expect(entries()).toEqual([
			{ type: 'event', name: 'screen_view', attributes: { screen: 'calendar' } },
			{
				type: 'journey',
				name: 'screen_content',
				ms: 500,
				attributes: { screen: 'calendar', source: 'cache', outcome: 'ok' }
			}
		]);
	});

	it('times a navigation from its start, and counts data the new page found while rendering', () => {
		const { screens, advance, entries } = setup();
		screens.shown('calendar');
		screens.settled('memory', 'ok');
		advance(1_000);
		screens.navigating();
		advance(40);
		screens.settled('network', 'ok');
		advance(80);
		screens.rendering();
		advance(10);
		screens.settled('memory', 'ok');
		advance(30);
		screens.shown('services_exams');
		expect(entries().at(-1)).toEqual({
			type: 'journey',
			name: 'screen_content',
			ms: 130,
			attributes: { screen: 'services_exams', source: 'memory', outcome: 'ok' }
		});
	});

	it('ends a screen left before its data came as cancelled', () => {
		const { screens, advance, entries } = setup();
		screens.shown('services_fees');
		advance(5_000);
		screens.navigating();
		screens.rendering();
		expect(entries().at(-1)).toEqual({
			type: 'journey',
			name: 'screen_content',
			ms: 5_000,
			attributes: { screen: 'services_fees', outcome: 'cancelled' }
		});
	});

	it('keeps timing a screen whose navigation away was cancelled', () => {
		const { screens, advance, entries } = setup();
		screens.shown('services_study_plan_edit');
		advance(100);
		// A guard on unsaved work cancels the navigation: no render follows.
		screens.navigating();
		advance(200);
		screens.settled('network', 'ok');
		expect(entries().at(-1)).toEqual({
			type: 'journey',
			name: 'screen_content',
			ms: 300,
			attributes: { screen: 'services_study_plan_edit', source: 'network', outcome: 'ok' }
		});
	});

	it('ends a screen whose data failed with the failure', () => {
		const { screens, entries } = setup();
		screens.shown('services_fees');
		screens.settled('network', 'offline');
		expect(entries().at(-1)).toMatchObject({
			name: 'screen_content',
			attributes: { screen: 'services_fees', source: 'network', outcome: 'offline' }
		});
	});

	it('forgets the screen waiting for data when reset', () => {
		const { screens, entries } = setup();
		screens.shown('profile');
		screens.reset();
		screens.settled('network', 'ok');
		screens.navigating();
		screens.rendering();
		expect(entries().filter((entry) => entry.type === 'journey')).toEqual([]);
	});
});
