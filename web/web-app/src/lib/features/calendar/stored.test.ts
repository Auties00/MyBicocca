import { describe, expect, it, vi } from 'vitest';
import type { CalendarsState } from '#lib/features/calendars/importer.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import type { CalendarEvent } from './model.ts';

const STAMP = '2026-12-01T08:00:00.000Z';
const GYM = '0b7c2c3e-5d0a-4a43-9f3e-1d5a6c7b8e9f';

const lesson = {
	id: 'lesson_1',
	source: 'lesson',
	date: '2026-12-03',
	start: 600,
	end: 720,
	title: 'BASI DI DATI',
	cancelled: false
} as CalendarEvent;

const kept: Record<string, unknown> = { 'lessons:2026-12': [lesson] };

const state: CalendarsState = {
	folders: [],
	calendars: [
		{
			id: GYM,
			kind: 'LOCAL',
			name: 'Palestra',
			description: null,
			ownerId: null,
			origin: null,
			createdAt: STAMP,
			updatedAt: STAMP,
			deletedAt: null
		}
	],
	settings: [
		{
			calendarId: 'system:lesson',
			colorKey: null,
			visible: false,
			folderId: null,
			sortOrder: 0,
			updatedAt: STAMP
		}
	],
	events: [
		{
			id: GYM,
			calendarId: GYM,
			uid: `${GYM}@mybicocca`,
			title: 'Palestra',
			notes: null,
			location: null,
			url: null,
			course: null,
			startDate: '2026-12-02',
			endDate: '2026-12-02',
			allDay: false,
			startTime: '19:00',
			endTime: '20:30',
			timeZone: 'Europe/Rome',
			rrule: 'FREQ=WEEKLY;BYDAY=WE',
			exDates: [],
			seriesId: null,
			recurrenceDate: null,
			status: 'CONFIRMED',
			sequence: 0,
			createdAt: STAMP,
			updatedAt: STAMP,
			deletedAt: null
		}
	]
};

const load = vi.fn(async () => {});

vi.mock('#lib/data/query.svelte.ts', () => ({
	cache: { peekStored: async (key: string) => kept[key] },
	policies: { live: {} }
}));
vi.mock('#lib/features/appointments/reservations.ts', () => ({
	reservationsQuery: () => ({ key: 'appointments' })
}));
vi.mock('#lib/features/elearning/queries.ts', () => ({
	courseDeadlinesQuery: () => ({ key: 'deadlines' })
}));
vi.mock('#lib/features/exams/queries.ts', () => ({ bookingsQuery: () => ({ key: 'bookings' }) }));
vi.mock('#lib/features/library/account.svelte.ts', () => ({
	libraryLinks: { of: () => undefined }
}));
vi.mock('#lib/features/library/queries.ts', () => ({
	myReservationsQuery: () => ({ key: 'library' })
}));
vi.mock('./queries.ts', () => ({
	lessonsQuery: (_scope: unknown, month: string) => ({ key: `lessons:${month}` })
}));
vi.mock('#lib/features/calendars/store.svelte.ts', () => ({
	calendarsStore: () => ({ load, state, events: state.events })
}));

const { storedEvents } = await import('./stored.ts');

describe('storedEvents', () => {
	it('reads the user calendars first, and leaves the hidden ones out of the first paint', async () => {
		const scope = { account: { id: 'acct' } } as SessionScope;
		const events = await storedEvents(scope, ['2026-12', '2026-11', '2027-01']);
		expect(load).toHaveBeenCalled();
		expect(events.some((event) => event.source === 'lesson')).toBe(false);
		// Every Wednesday from December 2 to the end of January.
		expect(events.map(({ date }) => date)).toEqual([
			'2026-12-02',
			'2026-12-09',
			'2026-12-16',
			'2026-12-23',
			'2026-12-30',
			'2027-01-06',
			'2027-01-13',
			'2027-01-20',
			'2027-01-27'
		]);
	});
});
