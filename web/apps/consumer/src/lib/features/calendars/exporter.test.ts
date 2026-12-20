import { describe, expect, it } from 'vitest';
import type { ExamEvent, LessonEvent } from '#lib/features/calendar/model.ts';
import { snapshotSequence } from '#lib/format/ics.ts';
import { fixtureBytes, fixtureJson } from '#lib/testing/fixtures.ts';
import { rfc5545Problems } from '#lib/testing/rfc5545.ts';
import { calendarIcs, icsFiles, monthsBetween, snapshotDates, snapshotEvents } from './exporter.ts';

const DIR = 'calendar/roundtrip/';

interface University {
	examStart: string;
	lessons: {
		id: string;
		date: string;
		start: string;
		end: string;
		title: string;
		building: string | null;
		room: string | null;
		teachers: string[];
		cancelled: boolean;
	}[];
	exams: {
		id: string;
		date: string;
		start: string;
		end: string;
		title: string;
		building: string | null;
		room: string | null;
		examTypeLabel: string | null;
		cancelled: boolean;
	}[];
}

const minutes = (time: string) => {
	const [hours, rest] = time.split(':').map(Number);
	return hours * 60 + rest;
};

/** The lessons and exams of the shared snapshot fixture, as the calendar holds them. */
function universityEvents(university: University): (LessonEvent | ExamEvent)[] {
	const common = (event: University['lessons'][number] | University['exams'][number]) => ({
		id: event.id,
		date: event.date,
		start: minutes(event.start),
		end: minutes(event.end),
		title: event.title,
		shortLabel: null,
		location:
			event.building || event.room
				? { building: event.building, room: event.room, mapsUrl: null }
				: null,
		cancelled: event.cancelled,
		activityCode: null
	});
	return [
		...university.lessons.map((lesson): LessonEvent => ({
			...common(lesson),
			source: 'lesson',
			subjectCode: null,
			partition: null,
			teachers: lesson.teachers
		})),
		...university.exams.map((exam): ExamEvent => ({
			...common(exam),
			source: 'exam',
			examTypeLabel: exam.examTypeLabel,
			bookingPosition: null,
			bookedAt: null,
			cancellableUntil: null
		}))
	];
}

describe('a snapshot of lessons and exams', () => {
	const university = fixtureJson<University>(`${DIR}university.json`);
	const { now } = fixtureJson<{ now: string }>(`${DIR}expected.json`);
	const dtstamp = Date.parse(now);
	const events = snapshotEvents(universityEvents(university), {
		now: dtstamp,
		examStart: university.examStart
	});
	const [file] = icsFiles([{ id: 'lessons', name: 'Università', colorKey: null, events }], {
		dtstamp
	});

	it('is the shared fixture byte for byte, as Android writes it', () => {
		expect(new TextEncoder().encode(file.text)).toEqual(
			new Uint8Array(fixtureBytes(`${DIR}web-snapshot.ics`))
		);
		expect(new Uint8Array(fixtureBytes(`${DIR}android-snapshot.ics`))).toEqual(
			new Uint8Array(fixtureBytes(`${DIR}web-snapshot.ics`))
		);
	});

	it('follows RFC 5545', () => {
		expect(rfc5545Problems(new TextEncoder().encode(file.text))).toEqual([]);
	});
});

describe('snapshotEvents', () => {
	const now = Date.parse('2026-12-04T10:00:00.000Z');
	const exam: ExamEvent = {
		id: 'pubexam_10865_50172_8_1',
		source: 'exam',
		date: '2027-01-19',
		start: 9 * 60,
		end: 9 * 60,
		title: 'ALGEBRA LINEARE E GEOMETRIA',
		shortLabel: null,
		location: null,
		cancelled: false,
		activityCode: 'E3101Q132',
		examTypeLabel: 'Scritto',
		bookingPosition: null,
		bookedAt: null,
		cancellableUntil: null,
		allDay: true,
		listing: {
			time: '09:00',
			enrolFrom: '2026-12-20',
			enrolTo: '2027-01-16',
			teachers: [],
			cdsId: 10865,
			adId: 50172,
			appId: 8
		}
	};

	it('writes an exam date as its day, with its start time in the notes', () => {
		const [row] = snapshotEvents([exam], { now, examStart: 'Inizio alle {time}' });
		expect(row).toMatchObject({
			uid: 'pubexam_10865_50172_8_1@mybicocca',
			title: 'Algebra Lineare e Geometria',
			notes: 'Scritto\nInizio alle 09:00',
			allDay: true,
			sequence: snapshotSequence(now)
		});
		const text = calendarIcs({ name: 'Esami', colorKey: null, events: [row], dtstamp: now });
		expect(text).toContain('DTSTART;VALUE=DATE:20270119\r\n');
		expect(text).toContain('DTEND;VALUE=DATE:20270120\r\n');
	});
});

describe('icsFiles', () => {
	const now = Date.parse('2026-12-04T10:00:00.000Z');
	const lesson = (id: string): LessonEvent => ({
		id,
		source: 'lesson',
		date: '2026-12-09',
		start: 14 * 60,
		end: 16 * 60,
		title: 'Basi di Dati',
		shortLabel: null,
		location: null,
		cancelled: false,
		activityCode: null,
		subjectCode: null,
		partition: null,
		teachers: []
	});
	const events = (ids: string[]) => snapshotEvents(ids.map(lesson), { now, examStart: '{time}' });

	it('writes one file per feed, or one holding them all with a shared lesson once', () => {
		const calendars = [
			{ id: 'a', name: 'Lezioni', colorKey: 'indigo' as const, events: events(['lesson_1']) },
			{ id: 'b', name: 'Lezioni', colorKey: null, events: events(['lesson_1', 'lesson_2']) }
		];
		expect(icsFiles(calendars, { dtstamp: now }).map((item) => item.name)).toEqual([
			'Lezioni.ics',
			'Lezioni-2.ics'
		]);
		const [single] = icsFiles(calendars, { dtstamp: now, single: 'MyBicocca' });
		expect(single.text.match(/BEGIN:VEVENT/g)).toHaveLength(2);
		expect(single.text).not.toContain('COLOR');
	});
});

describe('snapshotDates', () => {
	it('runs to the end of the semester, exam session included', () => {
		expect(snapshotDates('semester', '2026-12-04')).toEqual({
			first: '2026-12-04',
			last: '2027-02-28'
		});
		expect(snapshotDates('semester', '2027-03-01').last).toBe('2027-08-31');
	});

	it('or three or six months on', () => {
		expect(snapshotDates('three-months', '2026-12-04').last).toBe('2027-03-03');
		expect(snapshotDates('six-months', '2026-12-04').last).toBe('2027-06-03');
	});

	it('spans whole months', () => {
		expect(monthsBetween('2026-12-04', '2027-02-28')).toEqual(['2026-12', '2027-01', '2027-02']);
	});
});
