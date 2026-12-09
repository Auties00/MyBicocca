import { describe, expect, it } from 'vitest';
import { fixtureFiles, fixtureJson, fixtureText } from '#lib/testing/fixtures.ts';
import {
	CALENDAR_LINK_BASE,
	decodeCalendarLink,
	decodeCanonical,
	encodeCalendarLink,
	encodeCanonical,
	linkFragment,
	MAX_COURSES,
	type CalendarLinkError,
	type SharedCalendar
} from './link.ts';

const DIR = 'calendar/calendar-link/';

const cases = fixtureFiles(DIR)
	.filter((name) => name.endsWith('.json'))
	.map((name) => name.slice(0, -'.json'.length));

describe.each(cases)('the shared fixture %s', (name) => {
	const fixture = fixtureJson<{ calendar: SharedCalendar; canonical: string }>(
		`${DIR}${name}.json`
	);

	it('writes the canonical JSON byte for byte', () => {
		expect(new TextEncoder().encode(encodeCanonical(fixture.calendar))).toEqual(
			new TextEncoder().encode(fixture.canonical)
		);
	});

	it('reads the link back to the calendar', async () => {
		const link = fixtureText(`${DIR}${name}.link.txt`).trim();
		expect(await decodeCalendarLink(link)).toEqual({ ok: true, calendar: fixture.calendar });
	});

	it('reads back what it writes', async () => {
		const link = await encodeCalendarLink(fixture.calendar);
		expect(link.startsWith(`${CALENDAR_LINK_BASE}#`)).toBe(true);
		expect(link).not.toContain('=');
		expect(await decodeCalendarLink(link)).toEqual({ ok: true, calendar: fixture.calendar });
	});
});

describe('legacy links', () => {
	it('decodes legacy /cartella links with mybicocca.folder format cleanly', async () => {
		const link = fixtureText(`${DIR}legacy-cartella.link.txt`).trim();
		const expected = fixtureJson<{ calendar: SharedCalendar }>(`${DIR}lessons-only.json`).calendar;
		expect(link.startsWith('https://web.mybicocca.it/cartella#')).toBe(true);
		expect(await decodeCalendarLink(link)).toEqual({ ok: true, calendar: expected });
	});

	it('rejects links on unrelated hosts', () => {
		expect(linkFragment('https://example.com/calendario#abc')).toBeNull();
		expect(linkFragment('https://web.mybicocca.it/other#abc')).toBeNull();
	});
});

describe('invalid links', () => {
	const invalid = fixtureJson<Record<string, { link: string; error: CalendarLinkError }>>(
		`${DIR}invalid/cases.json`
	);

	it.each(Object.entries(invalid))('%s', async (_, { link, error }) => {
		expect(await decodeCalendarLink(link)).toEqual({ ok: false, error });
	});

	it('takes padding and the spaces a chat adds around a link', async () => {
		const link = fixtureText(`${DIR}lessons-only.link.txt`).trim();
		const padded = `  ${link}${'='.repeat((4 - (link.split('#')[1].length % 4)) % 4)}\n`;
		expect((await decodeCalendarLink(padded)).ok).toBe(true);
	});

	it('refuses more courses than a calendar holds', () => {
		const row = '["E3101Q109","Basi di Dati",2026,2]';
		const text = `{"f":"mybicocca.calendar","v":1,"n":"x","aa":2026,"cds":"E3101Q","inc":"l","c":[${Array(
			MAX_COURSES + 1
		)
			.fill(row)
			.join(',')}]}`;
		expect(decodeCanonical(text)).toEqual({ ok: false, error: 'malformed' });
	});
});

describe('encodeCanonical', () => {
	const calendar: SharedCalendar = {
		name: `  ${'Corso '.repeat(20)}  `,
		academicYear: 2026,
		programCode: 'E3101Q',
		include: { lessons: true, exams: false },
		courses: [
			{
				adCod: 'E3101Q109',
				name: 'Basi di Dati',
				offerYear: 2026,
				courseYear: 2,
				programCode: 'E3101Q',
				stream: null,
				exerciseGroup: null,
				labGroup: null,
				unitIds: []
			}
		]
	};

	it('cuts the name to 80 characters and leaves out a programme equal to the calendar', () => {
		const json = JSON.parse(encodeCanonical(calendar)) as { n: string; c: unknown[][] };
		expect(json.n.length).toBeLessThanOrEqual(80);
		expect(json.n).toBe(json.n.trim());
		expect(json.c[0]).toEqual(['E3101Q109', 'Basi di Dati', 2026, 2]);
	});
});
