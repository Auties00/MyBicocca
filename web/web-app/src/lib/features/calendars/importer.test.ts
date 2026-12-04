import { describe, expect, it } from 'vitest';
import { fixtureBytes, fixtureJson, fixtureText } from '#lib/testing/fixtures.ts';
import { decodeBundle, type CalendarBundle } from './bundle.ts';
import {
	findContentDuplicates,
	importedCalendar,
	planBundleCopy,
	planBundleRestore,
	planIcsImport,
	type CalendarsState,
	type ContentDuplicate,
	type SystemEventKey
} from './importer.ts';
import type { UserEventSeries } from './model.ts';
import { parseIcs } from './parse.ts';

const now = Date.parse('2026-12-04T10:00:00.000Z');
const ids = () => {
	let next = 0;
	return () => `id-${++next}`;
};
const parse = (name: string) => parseIcs(fixtureBytes(`calendar/ics/${name}.ics`), '2026-10-01');

describe('content duplicates', () => {
	it('match the university events of the shared fixture', () => {
		const { systemEvents, duplicates } = fixtureJson<{
			systemEvents: SystemEventKey[];
			duplicates: ContentDuplicate[];
		}>('calendar/ics/university-duplicate.dedupe.json');
		const parsed = parse('university-duplicate');
		expect(findContentDuplicates(parsed.events, systemEvents)).toEqual(duplicates);

		const plan = planIcsImport({
			parsed,
			calendarId: 'c',
			existing: [],
			systemEvents,
			now,
			newId: ids()
		});
		expect(plan.duplicates).toEqual(duplicates);
		expect(plan.inserted).toBe(parsed.events.length - duplicates.length);
		const kept = planIcsImport({
			parsed,
			calendarId: 'c',
			existing: [],
			systemEvents,
			keepDuplicates: true,
			now,
			newId: ids()
		});
		expect(kept.inserted).toBe(parsed.events.length);
	});
});

describe('planIcsImport', () => {
	it('changes nothing when the same file comes again', () => {
		const parsed = parse('google');
		const first = planIcsImport({ parsed, calendarId: 'c', existing: [], now, newId: ids() });
		expect(first.inserted).toBe(3);
		const again = planIcsImport({
			parsed,
			calendarId: 'c',
			existing: first.writes,
			now,
			newId: ids()
		});
		expect(again).toMatchObject({ writes: [], inserted: 0, updated: 0, unchanged: 3 });
	});

	it('updates on a higher SEQUENCE and keeps a newer local edit', () => {
		const parsed = parse('google');
		const [row] = planIcsImport({
			parsed,
			calendarId: 'c',
			existing: [],
			now,
			newId: ids()
		}).writes;
		const local: UserEventSeries = { ...row, title: 'Rinominata', sequence: 2 };
		const older = planIcsImport({ parsed, calendarId: 'c', existing: [local], now, newId: ids() });
		expect(older.older).toBe(1);
		const bumped = { ...parsed, events: [{ ...parsed.events[0], sequence: 3 }] };
		const update = planIcsImport({
			parsed: bumped,
			calendarId: 'c',
			existing: [local],
			now,
			newId: ids()
		});
		expect(update.updated).toBe(1);
		expect(update.writes[0]).toMatchObject({
			id: row.id,
			title: 'Riunione associazione',
			sequence: 3
		});
		expect(Date.parse(update.writes[0].updatedAt)).toBeGreaterThan(Date.parse(local.updatedAt));
	});

	it('brings a deleted event back only when the file is newer', () => {
		const parsed = parse('cancelled');
		const [row] = planIcsImport({
			parsed,
			calendarId: 'c',
			existing: [],
			now,
			newId: ids()
		}).writes;
		const deleted = {
			...row,
			title: 'x',
			deletedAt: '2026-11-06T00:00:00.000Z',
			updatedAt: '2026-11-06T00:00:00.000Z'
		};
		const stale = planIcsImport({
			parsed: { ...parsed, events: [parsed.events[0]] },
			calendarId: 'c',
			existing: [deleted],
			now
		});
		expect(stale).toMatchObject({ writes: [], older: 1 });
		const newer = { ...parsed, events: [{ ...parsed.events[0], sequence: 4 }] };
		const revived = planIcsImport({ parsed: newer, calendarId: 'c', existing: [deleted], now });
		expect(revived.revived).toBe(1);
		expect(revived.writes[0].deletedAt).toBeNull();
	});

	it('links edited occurrences to their master', () => {
		const plan = planIcsImport({
			parsed: parse('exdate-recurrence-id'),
			calendarId: 'c',
			existing: [],
			now,
			newId: ids()
		});
		const master = plan.writes.find((row) => row.rrule !== null)!;
		const overrides = plan.writes.filter((row) => row.recurrenceDate !== null);
		expect(overrides).toHaveLength(3);
		expect(overrides.every((row) => row.seriesId === master.id)).toBe(true);
		expect(master.exDates).toEqual(
			expect.arrayContaining(['2026-10-20', '2026-10-27', '2026-11-24'])
		);
	});

	it('adds an edited occurrence to a master already in the calendar', () => {
		const parsed = parse('exdate-recurrence-id');
		const first = planIcsImport({ parsed, calendarId: 'c', existing: [], now, newId: ids() });
		const master = { ...first.writes.find((row) => row.rrule !== null)!, exDates: [] };
		const plan = planIcsImport({
			parsed: {
				...parsed,
				events: parsed.events.filter((event) => event.recurrenceDate === '2026-11-24')
			},
			calendarId: 'c',
			existing: [master],
			now,
			newId: ids()
		});
		expect(plan.writes.map((row) => [row.recurrenceDate, row.seriesId, row.exDates])).toEqual([
			['2026-11-24', master.id, []],
			[null, null, ['2026-11-24']]
		]);
	});

	it('sums up the file for the preview', () => {
		const plan = planIcsImport({
			parsed: parse('allday-multiday'),
			calendarId: 'c',
			existing: [],
			now
		});
		expect(plan.summary).toEqual({
			events: 6,
			recurring: 2,
			allDay: 6,
			firstDate: '2026-10-05',
			lastDate: null
		});
	});
});

describe('importedCalendar', () => {
	it('takes the name and colour from the file, or falls back', () => {
		const apple = importedCalendar({
			parsed: parse('apple'),
			fileName: 'palestra.ics',
			fallbackName: 'Calendario',
			usedColors: [],
			now,
			id: 'c'
		});
		expect(apple.calendar).toMatchObject({ id: 'c', kind: 'IMPORTED', name: 'Palestra' });
		expect(apple.settings.colorKey).toBe('amber');
		const outlook = importedCalendar({
			parsed: parse('outlook-windows-tz'),
			fileName: 'invito.ics',
			fallbackName: 'Calendario',
			usedColors: ['orange'],
			now
		});
		expect(outlook.calendar.name).toBe('invito');
		expect(outlook.settings.colorKey).toBe('amber');
	});
});

const empty: CalendarsState = { folders: [], calendars: [], settings: [], events: [] };
const bundle = (name: string) =>
	decodeBundle(fixtureText(`calendar/bundle/${name}.mybicocca.json`)).bundle as CalendarBundle;

describe('planBundleRestore', () => {
	it('restores everything into an empty account', () => {
		const backup = bundle('v1-backup');
		const plan = planBundleRestore(backup, empty, { applySystemSettings: true });
		expect(plan.events).toHaveLength(backup.events.length);
		expect(plan.settings).toHaveLength(backup.settings.length);
	});

	it('keeps newer local records and the university settings unless asked', () => {
		const backup = bundle('v1-backup');
		const studio = {
			...backup.calendars[0],
			name: 'Studio 2',
			updatedAt: '2027-01-01T00:00:00.000Z'
		};
		const plan = planBundleRestore(
			backup,
			{ ...empty, calendars: [studio] },
			{ applySystemSettings: false }
		);
		expect(plan.calendars.map(({ id }) => id)).not.toContain(studio.id);
		expect(plan.settings.some(({ calendarId }) => calendarId.startsWith('system:'))).toBe(false);
	});
});

describe('planBundleCopy', () => {
	it('gives everything new ids and keeps names apart', () => {
		const share = bundle('v1-share');
		const state: CalendarsState = {
			...empty,
			folders: [{ ...share.folders[0], id: 'mine', name: 'sport' }],
			calendars: [{ ...share.calendars[0], id: 'other' }]
		};
		const plan = planBundleCopy(share, state, {
			now,
			fileName: 'palestra.mybicocca.json',
			newId: ids()
		});
		expect(plan.folders).toEqual([]);
		expect(plan.calendars).toHaveLength(1);
		expect(plan.calendars[0]).toMatchObject({
			name: 'Palestra (2)',
			kind: 'IMPORTED',
			origin: { copiedFrom: share.calendars[0].id, fileName: 'palestra.mybicocca.json' }
		});
		expect(plan.settings[0]).toMatchObject({
			calendarId: plan.calendars[0].id,
			folderId: 'mine',
			colorKey: 'orange'
		});
		expect(plan.events[0]).toMatchObject({
			calendarId: plan.calendars[0].id,
			uid: share.events[0].uid
		});
		expect(plan.events[0].id).not.toBe(share.events[0].id);
	});

	it('leaves deleted records and the university settings behind', () => {
		const plan = planBundleCopy(bundle('v1-backup'), empty, { now, fileName: null, newId: ids() });
		expect(plan.calendars.map(({ name }) => name)).toEqual([
			'Studio',
			'Palestra',
			'Associazione Studenti'
		]);
		expect(plan.folders.map(({ name }) => name)).toEqual(['Personale']);
		expect(plan.settings).toHaveLength(3);
		const master = plan.events.find((event) => event.rrule?.includes('MO,WE'))!;
		const override = plan.events.find((event) => event.recurrenceDate !== null)!;
		expect(override.seriesId).toBe(master.id);
		expect(plan.events.some((event) => event.title === 'Colloquio tirocinio')).toBe(false);
	});
});
