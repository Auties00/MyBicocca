import { describe, expect, it, vi } from 'vitest';
import type { PersistedEntry } from '#lib/data/queryCache.ts';
import type { RecordPersistence } from '#lib/data/queryStore.ts';
import {
	defaultCalendarId,
	defaultStart,
	duplicateForm,
	editTarget,
	eventDeletion,
	eventDrafts,
	eventProblems,
	formFor,
	newEventForm,
	sameEventForm,
	savedOccurrence,
	seriesRows,
	withStart,
	type EventForm
} from './editor.ts';
import type { UserEventSeries } from './model.ts';
import { occurrenceId, userOccurrences } from './occurrences.ts';

vi.mock('#lib/data/session.svelte.ts', () => ({ session: { accounts: [] } }));

const { CalendarsStore } = await import('./store.svelte.ts');

const CALENDAR = '0b7c4f1e-2d3a-4b5c-8d9e-0f1a2b3c4d5e';
const OTHER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const SERIES = '5f1d2c3b-4a59-4e6f-8a7b-9c0d1e2f3a4b';
const OVERRIDE = 'aa11bb22-cc33-4d44-8e55-ff6677889900';
const STAMP = '2026-11-01T10:00:00.000Z';

function series(fields: Partial<UserEventSeries> = {}): UserEventSeries {
	return {
		id: SERIES,
		calendarId: CALENDAR,
		uid: `${SERIES}@mybicocca`,
		title: 'Studio Algoritmi',
		notes: null,
		location: 'Biblioteca',
		url: null,
		course: null,
		startDate: '2026-12-01',
		endDate: '2026-12-01',
		allDay: false,
		startTime: '17:00',
		endTime: '19:00',
		timeZone: 'Europe/Rome',
		rrule: 'FREQ=WEEKLY;BYDAY=TU,TH',
		exDates: [],
		seriesId: null,
		recurrenceDate: null,
		status: 'CONFIRMED',
		sequence: 2,
		createdAt: STAMP,
		updatedAt: STAMP,
		deletedAt: null,
		...fields
	};
}

const ids = (...values: string[]) => {
	const queue = [...values];
	return () => queue.shift() ?? 'unexpected';
};

describe('new event form', () => {
	it('starts at the next hour today and at nine on other days', () => {
		expect(defaultStart('2026-12-04', '2026-12-04', 10 * 60 + 20)).toBe(11 * 60);
		expect(defaultStart('2026-12-04', '2026-12-04', 10 * 60)).toBe(11 * 60);
		expect(defaultStart('2026-12-05', '2026-12-04', 10 * 60)).toBe(9 * 60);
		expect(defaultStart('2026-12-04', '2026-12-04', 23 * 60 + 30)).toBe(23 * 60);
	});

	it('lasts an hour, past midnight onto the next day', () => {
		const late = newEventForm({ date: '2026-12-04', startMinutes: 23 * 60, calendarId: '' });
		expect([late.startDate, late.startTime, late.endDate, late.endTime]).toEqual([
			'2026-12-04',
			'23:00',
			'2026-12-05',
			'00:00'
		]);
		expect(late.weekdays).toEqual(['FR']);
		expect(eventProblems({ ...late, title: 'Ripasso' })).toEqual({});
	});

	it('moves the end and the weekday with the start', () => {
		const form = newEventForm({ date: '2026-12-01', startMinutes: 17 * 60, calendarId: '' });
		const moved = withStart({ ...form, endTime: '19:30' }, '2026-12-03', '22:00');
		expect([moved.endDate, moved.endTime]).toEqual(['2026-12-04', '00:30']);
		expect(moved.weekdays).toEqual(['TH']);

		const picked = withStart({ ...form, weekdays: ['TU', 'TH'] }, '2026-12-02', '17:00');
		expect(picked.weekdays).toEqual(['TU', 'WE', 'TH']);

		const allDay = withStart(
			{ ...form, allDay: true, endDate: '2026-12-03' },
			'2026-12-10',
			form.startTime
		);
		expect(allDay.endDate).toBe('2026-12-12');
	});
});

describe('weekly repeats', () => {
	it('always fall on the weekday the event starts on, so the first occurrence follows the rule', () => {
		const form = {
			...newEventForm({ date: '2026-12-01', startMinutes: 17 * 60, calendarId: CALENDAR }),
			title: 'Ripasso',
			repeat: 'weekly' as const,
			weekdays: ['MO' as const, 'WE' as const]
		};
		const [draft] = eventDrafts({ kind: 'new' }, form, {
			newId: ids(SERIES),
			calendarId: CALENDAR
		});
		expect(draft.rrule).toBe('FREQ=WEEKLY;BYDAY=MO,TU,WE');
	});

	it('keep an imported rule that skips the weekday the event starts on as it is', () => {
		const row = series({ rrule: 'FREQ=WEEKLY;BYDAY=MO,WE' });
		const target = { kind: 'series' as const, row };
		const form = formFor(target);
		expect(form.repeat).toBe('custom');
		const [draft] = eventDrafts(
			target,
			{ ...form, title: 'Ripasso' },
			{
				newId: ids(),
				calendarId: CALENDAR
			}
		);
		expect(draft.rrule).toBe('FREQ=WEEKLY;BYDAY=MO,WE');
	});
});

describe('form problems', () => {
	const base = (): EventForm => ({
		...newEventForm({ date: '2026-12-04', startMinutes: 10 * 60, calendarId: CALENDAR }),
		title: 'Ripasso'
	});

	it('asks for a title and an end after the start', () => {
		expect(eventProblems({ ...base(), title: '  ' }).title).toBe('required');
		expect(eventProblems({ ...base(), endTime: '09:00' }).end).toBe('before-start');
		expect(eventProblems({ ...base(), endTime: '10:00' }).end).toBeUndefined();
		expect(eventProblems({ ...base(), endDate: '2026-12-05', endTime: '09:00' })).toEqual({});
		expect(eventProblems({ ...base(), startDate: '' }).start).toBe('invalid');
	});

	it('ignores the times of an all-day event', () => {
		const form = { ...base(), allDay: true, startTime: '', endTime: '' };
		expect(eventProblems(form)).toEqual({});
		expect(eventProblems({ ...form, endDate: '2026-12-03' }).end).toBe('before-start');
	});

	it('checks how a repeat ends only when it repeats', () => {
		const until = { ...base(), ends: 'until' as const, until: '2026-12-01' };
		expect(eventProblems(until)).toEqual({});
		expect(eventProblems({ ...until, repeat: 'daily' }).until).toBe('before-start');
		const count = { ...base(), repeat: 'weekly' as const, ends: 'count' as const };
		expect(eventProblems({ ...count, count: '0' }).count).toBe('invalid');
		expect(eventProblems({ ...count, count: '1000' }).count).toBe('invalid');
		expect(eventProblems({ ...count, count: '12' })).toEqual({});
	});
});

describe('editing a series', () => {
	it('reads the repeat back as the preset it is', () => {
		const form = formFor({ kind: 'series', row: series() });
		expect([form.repeat, form.weekdays, form.ends]).toEqual(['weekly', ['TU', 'TH'], 'never']);
		expect(
			formFor({ kind: 'series', row: series({ rrule: 'FREQ=WEEKLY;INTERVAL=2;COUNT=6' }) })
		).toMatchObject({ repeat: 'biweekly', weekdays: ['TU'], ends: 'count', count: '6' });
		const custom = formFor({
			kind: 'series',
			row: series({ rrule: 'FREQ=MONTHLY;INTERVAL=3;UNTIL=20270601' })
		});
		expect([custom.repeat, custom.ends, custom.until]).toEqual(['custom', 'until', '2027-06-01']);
	});

	it('writes back the same series when nothing changed', () => {
		for (const rrule of [
			'FREQ=WEEKLY;BYDAY=TU,TH',
			'FREQ=MONTHLY;INTERVAL=3;UNTIL=20270601',
			'FREQ=DAILY;COUNT=5',
			null
		]) {
			const row = series({ rrule, course: { activityCode: 'F1801Q131', name: 'ALGORITMI' } });
			const target = { kind: 'series' as const, row };
			const form = formFor(target);
			expect(sameEventForm(form, structuredClone(form))).toBe(true);
			const [draft] = eventDrafts(target, form, { newId: ids(), calendarId: CALENDAR });
			expect({ ...row, ...draft }).toEqual(row);
			expect(draft).not.toHaveProperty('sequence');
		}
	});

	it('keeps the occurrence id when a one-off starts repeating', () => {
		const row = series({ rrule: null, startDate: '2026-12-03', endDate: '2026-12-03' });
		const target = { kind: 'series' as const, row };
		const form = { ...formFor(target), repeat: 'weekly' as const };
		const [draft] = eventDrafts(target, form, { newId: ids(), calendarId: CALENDAR });
		expect(draft).toMatchObject({ id: SERIES, rrule: 'FREQ=WEEKLY;BYDAY=TH' });
		const saved = { ...row, ...draft, uid: row.uid };
		expect(savedOccurrence(target, [saved])?.occurrenceId).toBe(occurrenceId(SERIES, '2026-12-03'));
	});

	it('trims text, drops times all-day and follows the form into another calendar', () => {
		const target = { kind: 'series' as const, row: series() };
		const form = {
			...formFor(target),
			title: '  Ripasso  ',
			notes: '  ',
			location: ' Aula U6 ',
			allDay: true
		};
		const [draft] = eventDrafts(target, form, { newId: ids(), calendarId: OTHER });
		expect(draft).toMatchObject({
			title: 'Ripasso',
			notes: null,
			location: 'Aula U6',
			startTime: null,
			endTime: null,
			calendarId: OTHER
		});
	});
});

describe('one occurrence of a series ("Solo questo")', () => {
	it('edits it on its own and has the series skip the day', () => {
		const master = series();
		const target = editTarget([master], occurrenceId(SERIES, '2026-12-08'), 'only');
		expect(target).toEqual({ kind: 'occurrence', master, slotDate: '2026-12-08', override: null });
		if (target?.kind !== 'occurrence') return;
		const form = formFor(target);
		expect([form.startDate, form.startTime, form.repeat]).toEqual(['2026-12-08', '17:00', 'none']);
		const drafts = eventDrafts(
			target,
			{ ...form, startTime: '18:00', endTime: '20:00' },
			{ newId: ids(OVERRIDE), calendarId: OTHER }
		);
		expect(drafts).toHaveLength(2);
		expect(drafts[0]).toMatchObject({ id: SERIES, exDates: ['2026-12-08'], rrule: master.rrule });
		expect(drafts[1]).toMatchObject({
			id: OVERRIDE,
			calendarId: CALENDAR,
			seriesId: SERIES,
			recurrenceDate: '2026-12-08',
			startDate: '2026-12-08',
			startTime: '18:00',
			rrule: null,
			exDates: []
		});
		expect(savedOccurrence(target, drafts as UserEventSeries[])?.occurrenceId).toBe(
			occurrenceId(SERIES, '2026-12-08')
		);
	});

	it('edits an occurrence edited before in place', () => {
		const master = series({ exDates: ['2026-12-08'] });
		const override = series({
			id: OVERRIDE,
			rrule: null,
			seriesId: SERIES,
			recurrenceDate: '2026-12-08',
			startDate: '2026-12-09',
			endDate: '2026-12-09',
			title: 'Spostato'
		});
		const target = editTarget([master, override], occurrenceId(SERIES, '2026-12-08'), 'only');
		if (target?.kind !== 'occurrence') throw new Error('expected an occurrence');
		expect(formFor(target)).toMatchObject({ title: 'Spostato', startDate: '2026-12-09' });
		const drafts = eventDrafts(target, formFor(target), { newId: ids(), calendarId: CALENDAR });
		expect(drafts.map((draft) => draft.id)).toEqual([OVERRIDE]);
	});

	it('opens the series for "Tutta la serie" and for a one-off', () => {
		const master = series();
		expect(editTarget([master], occurrenceId(SERIES, '2026-12-08'), 'all')).toEqual({
			kind: 'series',
			row: master,
			slotDate: '2026-12-08',
			override: null
		});
		const single = series({ rrule: null });
		expect(editTarget([single], occurrenceId(SERIES, '2026-12-01'), 'only')?.kind).toBe('series');
		expect(
			editTarget([{ ...master, deletedAt: STAMP }], occurrenceId(SERIES, '2026-12-08'), 'all')
		).toBeNull();
	});
});

describe('deleting', () => {
	const override = series({
		id: OVERRIDE,
		rrule: null,
		seriesId: SERIES,
		recurrenceDate: '2026-12-10',
		startDate: '2026-12-10',
		endDate: '2026-12-10'
	});

	it('skips one day of a series, or takes the whole of it', () => {
		const rows = [series(), override];
		expect(eventDeletion(rows, occurrenceId(SERIES, '2026-12-08'), 'only')).toMatchObject({
			save: [{ id: SERIES, exDates: ['2026-12-08'] }],
			remove: []
		});
		expect(eventDeletion(rows, occurrenceId(SERIES, '2026-12-10'), 'only')).toEqual({
			save: [],
			remove: [OVERRIDE]
		});
		expect(eventDeletion(rows, occurrenceId(SERIES, '2026-12-10'), 'all')).toEqual({
			save: [],
			remove: [SERIES]
		});
		const single = series({ rrule: null });
		expect(eventDeletion([single], occurrenceId(SERIES, '2026-12-01'), 'only')).toEqual({
			save: [],
			remove: [SERIES]
		});
		expect(eventDeletion([single], 'lesson_1', 'all')).toBeNull();
	});

	it('exports a series with its edited occurrences', () => {
		const gone = { ...override, id: '11111111-2222-4333-8444-555555555555', deletedAt: STAMP };
		expect(
			seriesRows([series(), override, gone], occurrenceId(SERIES, '2026-12-08')).map(
				(row) => row.id
			)
		).toEqual([SERIES, OVERRIDE]);
	});
});

describe('duplicating and the calendar of a new event', () => {
	it('copies the occurrence and the repeat from its day', () => {
		const form = duplicateForm([series({ course: { activityCode: 'X1', name: 'ALGORITMI' } })], {
			occurrenceId: occurrenceId(SERIES, '2026-12-08'),
			firstDate: '2026-12-08'
		});
		expect(form).toMatchObject({
			title: 'Studio Algoritmi',
			startDate: '2026-12-08',
			repeat: 'weekly',
			weekdays: ['TU', 'TH'],
			course: { activityCode: 'X1', name: 'ALGORITMI' }
		});
		const [draft] = eventDrafts({ kind: 'new' }, form!, {
			newId: ids(OVERRIDE),
			calendarId: CALENDAR
		});
		expect(draft).toMatchObject({ id: OVERRIDE, exDates: [], seriesId: null, url: null });
	});

	it('goes where the latest event went, else into the first calendar that takes events', () => {
		const calendars = [
			{ id: CALENDAR, kind: 'LOCAL' },
			{ id: OTHER, kind: 'IMPORTED' },
			{ id: 'shared', kind: 'SHARED' }
		];
		const event = (calendarId: string, updatedAt: string, deletedAt: string | null = null) => ({
			calendarId,
			updatedAt,
			deletedAt
		});
		expect(defaultCalendarId(calendars, [])).toBe(CALENDAR);
		expect(
			defaultCalendarId(calendars, [
				event(CALENDAR, '2026-11-01T10:00:00.000Z'),
				event(OTHER, '2026-11-02T10:00:00.000Z'),
				event('shared', '2026-11-03T10:00:00.000Z'),
				event(CALENDAR, '2026-11-04T10:00:00.000Z', '2026-11-04T10:00:00.000Z')
			])
		).toBe(OTHER);
		expect(defaultCalendarId([{ id: 'shared', kind: 'SHARED' }], [])).toBe('');
	});
});

/** IndexedDB as the store sees it, in memory. */
function memoryPersistence(): RecordPersistence {
	const records = new Map<string, PersistedEntry>();
	return {
		read: async (key) => structuredClone(records.get(key)),
		write: async (key, entry) => void records.set(key, structuredClone(entry)),
		remove: async (prefix) => {
			for (const key of [...records.keys()]) {
				if (key === prefix || key.startsWith(`${prefix}/`)) records.delete(key);
			}
		},
		entries: async (prefix) =>
			[...records.entries()]
				.filter(([key]) => key.startsWith(`${prefix}/`))
				.map(([key, entry]): [string, PersistedEntry] => [key, structuredClone(entry)])
	};
}

describe('saving through the store', () => {
	let now = Date.parse('2026-12-04T10:00:00.000Z');
	const store = new CalendarsStore('editor', {
		persistence: memoryPersistence(),
		lock: (_name, run) => run(),
		bus: { post: () => {}, listen: () => () => {} },
		now: () => (now += 1000),
		volatile: async () => false,
		persistStorage: async () => true
	});

	it('bumps SEQUENCE when the timing changes, and only then', async () => {
		await store.load();
		const calendar = await store.createCalendar({ name: 'Studio' });
		const form = {
			...newEventForm({ date: '2026-12-01', startMinutes: 17 * 60, calendarId: calendar.id }),
			title: 'Ripasso',
			repeat: 'weekly' as const
		};
		const [created] = await store.saveEvents(
			eventDrafts({ kind: 'new' }, form, { newId: () => SERIES, calendarId: calendar.id })
		);
		expect(created.sequence).toBe(0);

		const renamed = { ...formFor({ kind: 'series', row: created }), title: 'Ripasso ASD' };
		const [same] = await store.saveEvents(
			eventDrafts({ kind: 'series', row: created }, renamed, {
				newId: ids(),
				calendarId: calendar.id
			})
		);
		expect([same.title, same.sequence]).toEqual(['Ripasso ASD', 0]);

		const later = withStart(formFor({ kind: 'series', row: same }), '2026-12-01', '18:00');
		const [moved] = await store.saveEvents(
			eventDrafts({ kind: 'series', row: same }, later, { newId: ids(), calendarId: calendar.id })
		);
		expect([moved.startTime, moved.endTime, moved.sequence]).toEqual(['18:00', '19:00', 1]);
	});

	it('keeps "Solo questo" apart from the series', async () => {
		const master = store.events.find((row) => row.id === SERIES)!;
		const target = editTarget(store.events, occurrenceId(SERIES, '2026-12-08'), 'only');
		if (target?.kind !== 'occurrence') throw new Error('expected an occurrence');
		const form = { ...formFor(target), title: 'Ripasso in aula', location: 'U6' };
		const saved = await store.saveEvents(
			eventDrafts(target, form, { newId: () => OVERRIDE, calendarId: master.calendarId })
		);
		const [skipping, override] = saved;
		expect([skipping.exDates, skipping.sequence]).toEqual([['2026-12-08'], master.sequence + 1]);
		expect(override).toMatchObject({
			seriesId: SERIES,
			recurrenceDate: '2026-12-08',
			uid: master.uid,
			sequence: master.sequence + 1
		});
		const week = userOccurrences(store.events, '2026-12-07', '2026-12-13');
		expect(week.map((piece) => [piece.date, piece.title])).toEqual([
			['2026-12-08', 'Ripasso in aula']
		]);

		const deletion = eventDeletion(store.events, occurrenceId(SERIES, '2026-12-08'), 'only')!;
		await store.deleteEvents(deletion.remove);
		expect(userOccurrences(store.events, '2026-12-07', '2026-12-13')).toEqual([]);
		expect(userOccurrences(store.events, '2026-12-14', '2026-12-20')).toHaveLength(1);
	});
});

describe('the occurrence shown after a save', () => {
	it('stays on an occurrence edited on its own when the whole series changes', () => {
		const master = series({ exDates: ['2026-12-08'] });
		const override = series({
			id: OVERRIDE,
			rrule: null,
			seriesId: SERIES,
			recurrenceDate: '2026-12-08',
			startDate: '2026-12-08',
			endDate: '2026-12-08',
			title: 'Cambiato'
		});
		const target = editTarget([master, override], occurrenceId(SERIES, '2026-12-08'), 'all');
		if (target?.kind !== 'series') throw new Error('expected the series');
		const [draft] = eventDrafts(
			target,
			{ ...formFor(target), location: 'Aula U6' },
			{ newId: ids(), calendarId: CALENDAR }
		);
		const saved = { ...master, ...draft } as UserEventSeries;
		expect(savedOccurrence(target, [saved])).toEqual({
			date: '2026-12-08',
			occurrenceId: occurrenceId(SERIES, '2026-12-08')
		});

		const moved = { ...saved, rrule: 'FREQ=WEEKLY;BYDAY=WE' };
		expect(savedOccurrence(target, [moved])?.occurrenceId).toBe(occurrenceId(SERIES, '2026-12-09'));
	});
});
