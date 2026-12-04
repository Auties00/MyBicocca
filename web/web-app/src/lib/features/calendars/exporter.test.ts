import { describe, expect, it } from 'vitest';
import type { ExamEvent, LessonEvent } from '#lib/features/calendar/model.ts';
import { snapshotSequence } from '#lib/format/ics.ts';
import { fixtureBytes, fixtureJson, fixtureText } from '#lib/testing/fixtures.ts';
import { BUNDLE_FORMAT, decodeBundle, encodeBundle } from './bundle.ts';
import type { ColorKey } from './colors.ts';
import {
	backupBundle,
	bundleFile,
	calendarIcs,
	exportOrder,
	icsFiles,
	monthsBetween,
	shareBundle,
	snapshotDates,
	snapshotSeries
} from './exporter.ts';
import type { CalendarsState } from './importer.ts';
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

describe('snapshotDates', () => {
	it('runs to the end of the semester, exam session included', () => {
		expect(snapshotDates('semester', '2026-12-04')).toEqual({
			first: '2026-12-04',
			last: '2027-02-28'
		});
		expect(snapshotDates('semester', '2028-01-10').last).toBe('2028-02-29');
		expect(snapshotDates('semester', '2027-03-01').last).toBe('2027-08-31');
		expect(snapshotDates('semester', '2027-09-01').last).toBe('2028-02-29');
	});

	it('or three or six months on', () => {
		expect(snapshotDates('three-months', '2026-12-04')).toEqual({
			first: '2026-12-04',
			last: '2027-03-03'
		});
		expect(snapshotDates('six-months', '2026-08-31').last).toBe('2027-02-27');
		expect(monthsBetween('2026-12-04', '2027-02-28')).toEqual(['2026-12', '2027-01', '2027-02']);
	});
});

describe('snapshotSeries', () => {
	const now = Date.parse('2026-12-04T10:00:00.000Z');
	const base = {
		shortLabel: null,
		activityCode: null,
		location: { room: 'U6-07', building: null, mapsUrl: null }
	};
	const lesson: LessonEvent = {
		...base,
		id: 'lesson_992',
		source: 'lesson',
		date: '2026-12-09',
		start: 14 * 60 + 30,
		end: 16 * 60 + 30,
		title: 'BASI DI DATI',
		cancelled: true,
		subjectCode: null,
		partition: null,
		teachers: ['MARIO ROSSI']
	};
	const exam: ExamEvent = {
		...base,
		id: 'exam_10001_25102_3',
		source: 'exam',
		date: '2027-01-20',
		start: 9 * 60,
		end: 11 * 60,
		title: 'Basi di Dati',
		location: { room: 'U6-06', building: null, mapsUrl: null },
		cancelled: false,
		examTypeLabel: 'Scritto',
		bookingPosition: 3,
		bookedAt: null,
		cancellableUntil: null
	};

	it('keeps the event ids as UIDs, with the minutes since 2025 as SEQUENCE', () => {
		const expected = fixtureJson<ExportCase>('calendar/ics-export/combined.json').events as {
			id: string;
			uid: string;
			sequence: number;
			status: string;
		}[];
		const [lessonRow, examRow] = snapshotSeries([lesson, exam], {
			now,
			examStart: 'Inizio alle {time}'
		});
		for (const row of [lessonRow, examRow]) {
			const fixture = expected.find((event) => event.id === row.id)!;
			expect([row.uid, row.sequence, row.status]).toEqual([
				fixture.uid,
				fixture.sequence,
				fixture.status
			]);
		}
		expect(lessonRow).toMatchObject({
			calendarId: 'system:lesson',
			title: 'Basi di Dati',
			notes: 'Mario Rossi',
			location: 'U6-07',
			startTime: '14:30',
			endTime: '16:30'
		});
		// Esse3 has no duration: the exam takes its day, with its start time in the notes.
		expect(examRow).toMatchObject({
			calendarId: 'system:exam',
			notes: 'Scritto\nInizio alle 09:00',
			allDay: true,
			startTime: null,
			endTime: null
		});
		const file = calendarIcs({ name: 'Esami', colorKey: null, events: [examRow], dtstamp: now });
		expect(file).toContain('UID:exam_10001_25102_3@mybicocca\r\n');
		expect(file).toContain('SEQUENCE:1011480\r\n');
		expect(file).toContain('DTSTART;VALUE=DATE:20270120\r\n');
		expect(file).toContain('DTEND;VALUE=DATE:20270121\r\n');
	});
});

describe('icsFiles', () => {
	const input = fixtureJson<ExportCase>('calendar/ics-export/combined.json');
	const all = events(input.events);
	const byCalendar = (id: string) => all.filter((event) => event.calendarId === id);

	it('writes the shared fixture in export order when the calendars go in one file', () => {
		const calendar = { name: input.calendar.name, colorKey: input.calendar.colorKey };
		const dtstamp = Date.parse(input.dtstamp);
		const [file] = icsFiles([{ id: 'x', ...calendar, events: all }], { dtstamp });
		expect(file.name).toBe('MyBicocca.ics');
		expect(file.text).toBe(
			calendarIcs({ ...calendar, events: [...all].sort(exportOrder), dtstamp })
		);
		const lines = (text: string) => text.replaceAll('\r\n ', '').split('\r\n').sort();
		expect(lines(file.text)).toEqual(lines(fixtureText('calendar/ics-export/combined.ics')));
	});

	it('lists events by day and time, a series before its edited occurrences', () => {
		const [file] = icsFiles([{ id: 'x', name: 'Studio', colorKey: null, events: all }], {
			dtstamp: 0
		});
		const starts = [...file.text.matchAll(/^DTSTART[^:]*:(\d{8})/gm)].map((match) => match[1]);
		expect(starts).toEqual([...starts].sort());
	});

	it('writes one file per calendar, or one calendar holding them all', () => {
		const calendars = [
			{
				id: 'a',
				name: 'Studio',
				colorKey: 'indigo' as const,
				events: byCalendar(all[0].calendarId)
			},
			{ id: 'system:lesson', name: 'Lezioni', colorKey: null, events: byCalendar('system:lesson') },
			{ id: 'b', name: 'Studio!', colorKey: null, events: [] }
		];
		const separate = icsFiles(calendars, { dtstamp: 0 });
		expect(separate.map((file) => file.name)).toEqual([
			'Studio.ics',
			'Lezioni.ics',
			'Studio-2.ics'
		]);
		expect(separate[1].text).toContain('X-WR-CALNAME:Lezioni');
		expect(separate[1].text).not.toContain('Studio di gruppo');

		const [single] = icsFiles(calendars, { dtstamp: 0, single: 'MyBicocca' });
		expect(single.name).toBe('MyBicocca.ics');
		expect(single.text).not.toContain('COLOR');
		expect(single.text.match(/BEGIN:VEVENT/g)).toHaveLength(
			calendars.reduce((total, calendar) => total + calendar.events.length, 0)
		);
	});

	it('keeps UIDs unique when two calendars in one file share one', () => {
		const studio = byCalendar(all[0].calendarId);
		const uids = new Set(studio.map((event) => event.uid));
		const copy = studio.map((event) => ({ ...event, id: `copy-${event.id}`, calendarId: 'b' }));
		const calendars = [
			{ id: 'a', name: 'Studio', colorKey: null, events: studio },
			{ id: 'b', name: 'Studio (2)', colorKey: null, events: copy }
		];
		const [single] = icsFiles(calendars, { dtstamp: 0, single: 'MyBicocca' });
		const written = [...single.text.replaceAll('\r\n ', '').matchAll(/^UID:(.+)$/gm)].map(
			(match) => match[1]
		);
		expect(written).toHaveLength(studio.length * 2);
		expect(written.filter((uid) => uids.has(uid))).toHaveLength(studio.length);
		expect(written.filter((uid) => uid.startsWith('b.'))).toHaveLength(studio.length);
		// An edited occurrence keeps its series' UID, the renamed one included.
		expect(new Set(written).size).toBe(uids.size * 2);
	});
});

describe('bundles', () => {
	const backup = decodeBundle(fixtureText('calendar/bundle/v1-backup.mybicocca.json'));
	if (backup.error !== null) throw new Error(backup.error);
	const state: CalendarsState = backup.bundle;
	const now = Date.parse('2026-12-04T10:00:00.000Z');

	it('backs up everything, deletions of the last 180 days included', () => {
		const old = { ...state.events[0], id: 'old', deletedAt: '2026-01-01T00:00:00.000Z' };
		const bundle = backupBundle(
			{ ...state, events: [...state.events, old] },
			{ now, appVersion: '2.4.0' }
		);
		expect(bundle).toMatchObject({
			purpose: 'backup',
			exportedAt: '2026-12-04T10:00:00.000Z',
			generator: { platform: 'web', appVersion: '2.4.0' }
		});
		expect(bundle.events.map((event) => event.id)).toEqual(
			[...state.events].sort(exportOrder).map((event) => event.id)
		);
		expect(bundle.settings).toEqual(
			[...state.settings].sort((a, b) => (a.calendarId < b.calendarId ? -1 : 1))
		);
		// What it writes reads back the same.
		const again = decodeBundle(encodeBundle(bundle));
		expect(again.error === null && again.bundle.events).toEqual(bundle.events);
		expect(bundleFile('x', 'MyBicocca backup 2026-12-04').name).toBe(
			'MyBicocca-backup-2026-12-04.mybicocca.json'
		);
	});

	it('shares the calendars picked, with their folders, and nothing else', () => {
		const calendar = state.calendars.find((item) => item.deletedAt === null)!;
		const bundle = shareBundle(state, [calendar.id, 'system:lesson'], { now, appVersion: '' });
		expect(bundle.purpose).toBe('share');
		expect(bundle.calendars.map((item) => item.id)).toEqual([calendar.id]);
		expect(bundle.settings.every((row) => row.calendarId === calendar.id)).toBe(true);
		expect(bundle.events.length).toBeGreaterThan(0);
		expect(
			bundle.events.every((event) => event.calendarId === calendar.id && event.deletedAt === null)
		).toBe(true);
		const folderId = bundle.settings[0]?.folderId;
		expect(bundle.folders.map((folder) => folder.id)).toEqual(folderId ? [folderId] : []);
	});
});
