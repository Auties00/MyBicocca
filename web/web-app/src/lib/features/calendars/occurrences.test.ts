import { describe, expect, it } from 'vitest';
import { fixtureJson } from '#lib/testing/fixtures.ts';
import type { UserEventSeries } from './model.ts';
import { occurrenceId, parseOccurrenceId, userOccurrences } from './occurrences.ts';

const SERIES = '9c4d6b2a-1f3e-4a5b-8c7d-0e1f2a3b4c5d';

function series(fields: Partial<UserEventSeries>): UserEventSeries {
	return {
		id: SERIES,
		calendarId: 'c',
		uid: `${SERIES}@mybicocca`,
		title: 'Ripasso',
		notes: null,
		location: null,
		url: null,
		course: null,
		startDate: '2026-10-05',
		endDate: '2026-10-05',
		allDay: false,
		startTime: '15:00',
		endTime: '17:00',
		timeZone: 'Europe/Rome',
		rrule: null,
		exDates: [],
		seriesId: null,
		recurrenceDate: null,
		status: 'CONFIRMED',
		sequence: 0,
		createdAt: '2026-09-28T08:00:00.000Z',
		updatedAt: '2026-09-28T08:00:00.000Z',
		deletedAt: null,
		...fields
	};
}

const brief = (rows: UserEventSeries[], from: string, to: string) =>
	userOccurrences(rows, from, to).map(
		({ id, date, start, end, allDay, continuesBefore, continuesAfter }) => ({
			id,
			date,
			start,
			end,
			allDay,
			continuesBefore,
			continuesAfter
		})
	);

describe('occurrence ids', () => {
	it('name the series and the day, and read back', () => {
		expect(occurrenceId(SERIES, '2026-10-05')).toBe(`user_${SERIES}_20261005`);
		expect(parseOccurrenceId(`user_${SERIES}_20261005`)).toEqual({
			seriesId: SERIES,
			slotDate: '2026-10-05'
		});
		expect(parseOccurrenceId(`user_${SERIES}_20261005_20261006`)).toEqual({
			seriesId: SERIES,
			slotDate: '2026-10-05'
		});
		expect(parseOccurrenceId('lesson_991')).toBeNull();
	});

	it('stay the same when a one-off gains a rule', () => {
		const once = userOccurrences([series({})], '2026-10-01', '2026-10-31');
		const weekly = userOccurrences([series({ rrule: 'FREQ=WEEKLY' })], '2026-10-01', '2026-10-31');
		expect(weekly[0].id).toBe(once[0].id);
		expect(weekly.map(({ date }) => date)).toEqual([
			'2026-10-05',
			'2026-10-12',
			'2026-10-19',
			'2026-10-26'
		]);
		expect(weekly.every(({ recurring }) => recurring)).toBe(true);
	});
});

describe('userOccurrences', () => {
	it('splits a timed event across midnight', () => {
		expect(
			brief(
				[
					series({
						startDate: '2026-11-05',
						endDate: '2026-11-07',
						startTime: '09:00',
						endTime: '13:00'
					})
				],
				'2026-11-01',
				'2026-11-30'
			)
		).toEqual([
			{
				id: `user_${SERIES}_20261105`,
				date: '2026-11-05',
				start: 540,
				end: 1440,
				allDay: false,
				continuesBefore: false,
				continuesAfter: true
			},
			{
				id: `user_${SERIES}_20261105_20261106`,
				date: '2026-11-06',
				start: 0,
				end: 1440,
				allDay: true,
				continuesBefore: true,
				continuesAfter: true
			},
			{
				id: `user_${SERIES}_20261105_20261107`,
				date: '2026-11-07',
				start: 0,
				end: 780,
				allDay: false,
				continuesBefore: true,
				continuesAfter: false
			}
		]);
	});

	it('adds no empty day for an end at midnight', () => {
		expect(
			brief(
				[
					series({
						startDate: '2026-10-16',
						endDate: '2026-10-17',
						startTime: '21:00',
						endTime: '00:00'
					})
				],
				'2026-10-01',
				'2026-10-31'
			)
		).toEqual([
			{
				id: `user_${SERIES}_20261016`,
				date: '2026-10-16',
				start: 1260,
				end: 1440,
				allDay: false,
				continuesBefore: false,
				continuesAfter: false
			}
		]);
	});

	it('shows the days of an all-day span inside the range only', () => {
		const days = brief(
			[
				series({
					allDay: true,
					startTime: null,
					endTime: null,
					startDate: '2026-11-02',
					endDate: '2026-11-06'
				})
			],
			'2026-11-04',
			'2026-11-30'
		);
		expect(
			days.map(({ date, allDay, continuesBefore }) => [date, allDay, continuesBefore])
		).toEqual([
			['2026-11-04', true, true],
			['2026-11-05', true, true],
			['2026-11-06', true, true]
		]);
	});

	it('replaces an edited occurrence and keeps its id', () => {
		// The override alone hides the day, even without the master's exDate.
		const master = series({ rrule: 'FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4' });
		const override = series({
			id: 'e7b1c2d3-4a5b-4c6d-8e9f-0a1b2c3d4e5f',
			seriesId: SERIES,
			recurrenceDate: '2026-10-07',
			startDate: '2026-10-08',
			endDate: '2026-10-08',
			title: 'Spostato'
		});
		const found = userOccurrences([master, override], '2026-10-01', '2026-10-31');
		expect(found.map(({ id, date, title, rowId }) => [id, date, title, rowId])).toEqual([
			[`user_${SERIES}_20261005`, '2026-10-05', 'Ripasso', SERIES],
			[`user_${SERIES}_20261007`, '2026-10-08', 'Spostato', override.id],
			[`user_${SERIES}_20261012`, '2026-10-12', 'Ripasso', SERIES],
			[`user_${SERIES}_20261014`, '2026-10-14', 'Ripasso', SERIES]
		]);
	});

	it('leaves deleted rows out and marks cancelled ones', () => {
		const found = userOccurrences(
			[series({ deletedAt: '2026-10-01T00:00:00.000Z' }), series({ id: 'b', status: 'CANCELLED' })],
			'2026-10-01',
			'2026-10-31'
		);
		expect(found.map(({ seriesId, cancelled }) => [seriesId, cancelled])).toEqual([['b', true]]);
	});
});

interface PiecesCase {
	name: string;
	rows: Partial<UserEventSeries>[];
	rangeStart: string;
	rangeEnd: string;
	expected: Record<string, unknown>[];
}

const piecesCases = fixtureJson<{ cases: PiecesCase[] }>(
	'calendar/recurrence/occurrence-pieces.json'
).cases;

const clock = (minutes: number) =>
	`${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

describe('userOccurrences on the shared cases', () => {
	it.each(piecesCases.map((entry) => [entry.name, entry] as const))('%s', (_, entry) => {
		const rows = entry.rows.map((row) =>
			series({ startTime: null, endTime: null, deletedAt: null, ...row })
		);
		const pieces = userOccurrences(rows, entry.rangeStart, entry.rangeEnd).map((piece) => ({
			id: piece.id,
			occurrenceId: piece.occurrenceId,
			date: piece.date,
			start: clock(piece.start),
			end: clock(piece.end),
			allDay: piece.allDay,
			recurring: piece.recurring,
			continuesBefore: piece.continuesBefore,
			continuesAfter: piece.continuesAfter
		}));
		expect(pieces).toEqual(entry.expected);
	});
});
