import { describe, expect, it } from 'vitest';
import { fixtureBytes, fixtureFiles, fixtureJson, fixtureText } from '#lib/testing/fixtures.ts';
import { EXPANSION_CAP } from './recurrence.ts';
import { MAX_ICS_EVENTS, parseIcs, type ParsedCalendar } from './parse.ts';

type Expected = ParsedCalendar & { today: string };

const cases = fixtureFiles('calendar/ics/')
	.filter((name) => name.endsWith('.ics'))
	.map((name) => name.slice(0, -'.ics'.length));

describe('parseIcs on the shared fixtures', () => {
	it('finds every case', () => {
		expect(cases.length).toBeGreaterThanOrEqual(21);
	});

	it.each(cases)('%s', (name) => {
		const { today, ...expected } = fixtureJson<Expected>(`calendar/ics/${name}.expected.json`);
		expect(parseIcs(fixtureBytes(`calendar/ics/${name}.ics`), today)).toEqual(expected);
	});
});

describe('parseIcs', () => {
	it('reads text as well as bytes', () => {
		const { today, ...expected } = fixtureJson<Expected>('calendar/ics/google.expected.json');
		expect(parseIcs(fixtureText('calendar/ics/google.ics'), today)).toEqual(expected);
	});

	it('never throws on rubbish', () => {
		for (const input of [
			'',
			'BEGIN:VCALENDAR',
			'END:VEVENT\r\nBEGIN:VEVENT',
			'\u0000\u0001;;;:::',
			'x'.repeat(10_000)
		]) {
			expect(() => parseIcs(input, '2026-10-01')).not.toThrow();
		}
	});

	it('turns an edited occurrence of an expanded rule into a one-off', () => {
		const file = [
			'BEGIN:VCALENDAR',
			'BEGIN:VEVENT',
			'UID:x',
			'DTSTART;VALUE=DATE:20261101',
			'RRULE:FREQ=MONTHLY;BYMONTHDAY=1,15;COUNT=3',
			'SUMMARY:Rata',
			'END:VEVENT',
			'BEGIN:VEVENT',
			'UID:x',
			'RECURRENCE-ID;VALUE=DATE:20261115',
			'DTSTART;VALUE=DATE:20261116',
			'SUMMARY:Rata spostata',
			'END:VEVENT',
			'END:VCALENDAR'
		].join('\r\n');
		const { events } = parseIcs(file, '2026-10-01');
		expect(
			events.map(({ uid, startDate, recurrenceDate }) => [uid, startDate, recurrenceDate])
		).toEqual([
			['x#20261101', '2026-11-01', null],
			['x#20261201', '2026-12-01', null],
			['x#20261115', '2026-11-16', null]
		]);
	});

	it('expands a lone RDATE list', () => {
		const file = [
			'BEGIN:VEVENT',
			'UID:r',
			'DTSTART;VALUE=DATE:20261101',
			'RDATE;VALUE=DATE:20261103,20261105',
			'SUMMARY:Turni',
			'END:VEVENT'
		].join('\n');
		const parsed = parseIcs(file, '2026-10-01');
		expect(parsed.events.map(({ uid }) => uid)).toEqual(['r#20261101', 'r#20261103', 'r#20261105']);
		expect(parsed.warnings).toEqual([{ code: 'expanded-rule', uid: 'r' }]);
	});

	it('keeps excluded days from using up the expansion cap', () => {
		const file = [
			'BEGIN:VCALENDAR',
			'BEGIN:VEVENT',
			'UID:daily@example.com',
			'DTSTART;VALUE=DATE:20261001',
			'RRULE:FREQ=DAILY;BYMONTH=1,2,3,4,5,6,7,8,9,10,11,12',
			'EXDATE;VALUE=DATE:20261001,20261002',
			'SUMMARY:Ogni giorno',
			'END:VEVENT',
			'END:VCALENDAR'
		].join('\r\n');
		const { events } = parseIcs(file, '2026-10-01');
		expect(events).toHaveLength(EXPANSION_CAP);
		expect(events[0].startDate).toBe('2026-10-03');
		expect(events.at(-1)!.startDate).toBe('2028-02-14');
	});

	it('stops at too many events, with a warning first', () => {
		const events = Array.from(
			{ length: MAX_ICS_EVENTS + 1 },
			(_, index) =>
				`BEGIN:VEVENT\r\nUID:e${index}@example.com\r\nDTSTART;VALUE=DATE:20261101\r\nEND:VEVENT\r\n`
		).join('');
		const parsed = parseIcs(`BEGIN:VCALENDAR\r\n${events}END:VCALENDAR\r\n`, '2026-10-01');
		expect(parsed.events).toHaveLength(MAX_ICS_EVENTS);
		expect(parsed.warnings[0]).toEqual({ code: 'too-many-events', uid: '' });
	});
});
