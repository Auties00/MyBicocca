import { describe, expect, it } from 'vitest';
import { fixtureFiles, fixtureJson, fixtureText } from '#lib/testing/fixtures.ts';
import { decodeBundle, encodeBundle, type CalendarBundle } from './bundle.ts';

interface Expected {
	error: string | null;
	bundle: unknown;
	skipped: unknown;
}

const cases = fixtureFiles('calendar/bundle/')
	.filter((name) => name.endsWith('.mybicocca.json'))
	.map((name) => name.slice(0, -'.mybicocca.json'.length));

/** Null fields left out, as the file writes them. */
function withoutNulls(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(withoutNulls);
	if (typeof value !== 'object' || value === null) return value;
	return Object.fromEntries(
		Object.entries(value)
			.filter(([, field]) => field !== null)
			.map(([key, field]) => [key, withoutNulls(field)])
	);
}

describe('bundles on the shared fixtures', () => {
	it('finds every case', () => {
		expect(cases).toEqual(
			expect.arrayContaining([
				'v1-backup',
				'v1-share',
				'v1-unknown-keys',
				'v2-future',
				'invalid-records'
			])
		);
	});

	it.each(cases)('%s', (name) => {
		const expected = fixtureJson<Expected>(`calendar/bundle/${name}.expected.json`);
		const decoded = decodeBundle(fixtureText(`calendar/bundle/${name}.mybicocca.json`));
		expect(decoded.error).toBe(expected.error);
		expect(decoded.skipped).toEqual(expected.skipped);
		if (decoded.error !== null) {
			expect(decoded.bundle).toBeNull();
			return;
		}
		expect(withoutNulls(decoded.bundle)).toEqual(expected.bundle);
		expect(JSON.parse(encodeBundle(decoded.bundle))).toEqual(expected.bundle);
	});
});

describe('encodeBundle', () => {
	it('reads back what it writes', () => {
		const decoded = decodeBundle(fixtureText('calendar/bundle/v1-backup.mybicocca.json'));
		const bundle = decoded.bundle as CalendarBundle;
		expect(decodeBundle(encodeBundle(bundle))).toEqual(decoded);
	});

	it('writes the defaults a reader would otherwise assume', () => {
		const decoded = decodeBundle(fixtureText('calendar/bundle/v1-unknown-keys.mybicocca.json'));
		const file = JSON.parse(encodeBundle(decoded.bundle as CalendarBundle));
		expect(file.events[1]).toMatchObject({
			timeZone: 'Europe/Rome',
			exDates: [],
			status: 'CONFIRMED',
			sequence: 0
		});
		expect(file.events[1]).not.toHaveProperty('rrule');
	});
});

describe('decodeBundle', () => {
	it('keeps an empty title but refuses a missing one', () => {
		const event = {
			id: 'e',
			calendarId: 'c',
			uid: 'e@mybicocca',
			startDate: '2026-11-10',
			endDate: '2026-11-10',
			allDay: true,
			createdAt: '2026-09-28T08:00:00.000Z',
			updatedAt: '2026-09-28T08:00:00.000Z'
		};
		const decoded = decodeBundle(
			JSON.stringify({
				format: 'mybicocca.calendars',
				version: 1,
				events: [{ ...event, title: '' }, event]
			})
		);
		expect(decoded.bundle?.events.map(({ title }) => title)).toEqual(['']);
		expect(decoded.skipped?.events).toBe(1);
	});

	it('gives an event without a UID the one the app would', () => {
		const decoded = decodeBundle(
			JSON.stringify({
				format: 'mybicocca.calendars',
				version: 1,
				events: [
					{
						id: 'e',
						calendarId: 'c',
						title: 'x',
						startDate: '2026-11-10',
						endDate: '2026-11-10',
						allDay: true,
						createdAt: '2026-09-28T08:00:00.000Z',
						updatedAt: '2026-09-28T08:00:00.000Z'
					}
				]
			})
		);
		expect(decoded.bundle?.events[0].uid).toBe('e@mybicocca');
	});

	it('reads a status as one of the three an event may have', () => {
		const event = (id: string, status: string) => ({
			id,
			calendarId: 'c',
			title: 'x',
			startDate: '2026-11-10',
			endDate: '2026-11-10',
			allDay: true,
			status,
			createdAt: '2026-09-28T08:00:00.000Z',
			updatedAt: '2026-09-28T08:00:00.000Z'
		});
		const decoded = decodeBundle(
			JSON.stringify({
				format: 'mybicocca.calendars',
				version: 1,
				events: [event('a', 'cancelled'), event('b', ''), event('c', 'X-POSTPONED')]
			})
		);
		expect(decoded.bundle?.events.map(({ status }) => status)).toEqual([
			'CANCELLED',
			'CONFIRMED',
			'CONFIRMED'
		]);
	});

	it('refuses a record whose rule this app cannot follow', () => {
		const decoded = decodeBundle(
			JSON.stringify({
				format: 'mybicocca.calendars',
				version: 1,
				events: [
					{
						id: 'e',
						calendarId: 'c',
						uid: 'e@mybicocca',
						title: 'x',
						startDate: '2026-11-10',
						endDate: '2026-11-10',
						allDay: true,
						rrule: 'FREQ=MONTHLY;BYDAY=-1FR',
						createdAt: '2026-09-28T08:00:00.000Z',
						updatedAt: '2026-09-28T08:00:00.000Z'
					}
				]
			})
		);
		expect(decoded.skipped?.events).toBe(1);
	});
});
