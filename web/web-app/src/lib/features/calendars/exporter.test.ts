import { describe, expect, it } from 'vitest';
import { fixtureBytes, fixtureJson } from '#lib/testing/fixtures.ts';
import { BUNDLE_FORMAT, decodeBundle } from './bundle.ts';
import type { ColorKey } from './colors.ts';
import { calendarIcs, snapshotSequence } from './exporter.ts';
import type { UserEventSeries } from './model.ts';

interface ExportCase {
	dtstamp: string;
	calendar: { name: string; colorKey: ColorKey | null };
	events: unknown[];
}

/** The fixture's events, read as a bundle's so that their left-out fields get their defaults. */
function events(records: unknown[]): UserEventSeries[] {
	const decoded = decodeBundle(
		JSON.stringify({ format: BUNDLE_FORMAT, version: 1, events: records })
	);
	if (decoded.error !== null) throw new Error(decoded.error);
	expect(decoded.skipped.events).toBe(0);
	return decoded.bundle.events;
}

describe('calendarIcs on the shared fixtures', () => {
	it.each(['personal', 'allday-no-color', 'combined'])('writes %s byte for byte', (name) => {
		const input = fixtureJson<ExportCase>(`calendar/ics-export/${name}.json`);
		const file = calendarIcs({
			name: input.calendar.name,
			colorKey: input.calendar.colorKey,
			events: events(input.events),
			dtstamp: input.dtstamp
		});
		expect(new TextEncoder().encode(file)).toEqual(
			new Uint8Array(fixtureBytes(`calendar/ics-export/${name}.ics`))
		);
	});

	it('leaves deleted events out', () => {
		const input = fixtureJson<ExportCase>('calendar/ics-export/allday-no-color.json');
		const [first, second] = events(input.events);
		const file = calendarIcs({
			name: 'Compleanni',
			colorKey: null,
			events: [first, { ...second, deletedAt: '2026-12-01T00:00:00.000Z' }],
			dtstamp: input.dtstamp
		});
		expect(file).toContain(first.uid);
		expect(file).not.toContain(second.uid);
	});
});

describe('snapshotSequence', () => {
	it('counts minutes since 2025', () => {
		expect(snapshotSequence(Date.UTC(2025, 0, 1))).toBe(0);
		expect(snapshotSequence(Date.parse('2026-12-04T10:00:00Z'))).toBe(1011480);
		expect(snapshotSequence(Date.parse('2026-12-04T10:00:59Z'))).toBe(1011480);
	});
});
