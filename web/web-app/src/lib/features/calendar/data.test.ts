import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CalendarsState } from '#lib/features/calendars/importer.ts';
import type { CalendarSettings, UserEventSeries } from '#lib/features/calendars/model.ts';
import type { CalendarEvent } from './model.ts';

/*
 * CalendarData over fake sources: every query answers at once from `answers`, the calendars store
 * is an object the test fills, and storage holds `stored` for the first paint. Vitest runs Svelte's
 * server build, where a derived is worked out again on each read and effects never run.
 */

const STAMP = '2026-12-01T08:00:00.000Z';
const STUDY = '5f1d2c3b-4a59-4e6f-8a7b-9c0d1e2f3a4b';

const lesson = (id: string, date = '2026-12-03') =>
	({
		id,
		source: 'lesson',
		date,
		start: 600,
		end: 720,
		title: 'BASI DI DATI',
		shortLabel: 'BD',
		location: null,
		cancelled: false,
		activityCode: null,
		subjectCode: null,
		partition: null,
		teachers: []
	}) as CalendarEvent;

const answers: Record<string, unknown> = {};
let stored: CalendarEvent[] = [];

const store = {
	loaded: false,
	state: { folders: [], calendars: [], settings: [], events: [] } as CalendarsState,
	get events() {
		return this.state.events.filter((event) => event.deletedAt === null);
	},
	load: async () => {}
};

vi.mock('#lib/data/session.svelte.ts', () => ({
	session: { current: { account: { id: 'acct' }, career: { id: 'career' } }, accounts: [] }
}));

vi.mock('#lib/data/query.svelte.ts', () => ({
	cache: { fetch: async () => undefined },
	policies: { live: {} },
	query: (options: () => { key: string } | undefined) => ({
		get data() {
			const key = options()?.key;
			return key === undefined ? undefined : answers[key];
		},
		get status() {
			return this.data === undefined ? 'pending' : 'success';
		},
		refreshing: false,
		error: undefined,
		updatedAt: 0,
		refresh: async () => {}
	})
}));

vi.mock('#lib/features/appointments/reservations.ts', () => ({
	reservationsQuery: () => ({ key: 'appointments' }),
	syncReservations: async () => {}
}));
vi.mock('#lib/features/elearning/queries.ts', () => ({
	courseDeadlinesQuery: () => ({ key: 'deadlines' }),
	enrolledCoursesQuery: () => ({ key: 'courses' })
}));
vi.mock('#lib/features/exams/queries.ts', () => ({ bookingsQuery: () => ({ key: 'bookings' }) }));
vi.mock('#lib/features/library/account.svelte.ts', () => ({
	libraryLinks: { of: () => ({ auth: undefined }) }
}));
vi.mock('#lib/features/library/queries.ts', () => ({
	myReservationsQuery: () => ({ key: 'library' })
}));
vi.mock('#lib/features/courseSelection/queries.ts', () => ({ staleTimetable: () => {} }));
vi.mock('./queries.ts', () => ({
	lessonsQuery: (_scope: unknown, month: string) => ({ key: `lessons:${month}` })
}));
vi.mock('./stored.ts', () => ({ storedEvents: async () => stored }));
vi.mock('#lib/features/calendars/store.svelte.ts', () => ({ calendarsStore: () => store }));

const { CalendarData } = await import('./data.svelte.ts');

const settings = (calendarId: string, visible: boolean): CalendarSettings => ({
	calendarId,
	colorKey: null,
	visible,
	folderId: null,
	sortOrder: 0,
	updatedAt: STAMP
});

const study: UserEventSeries = {
	id: STUDY,
	calendarId: STUDY,
	uid: `${STUDY}@mybicocca`,
	title: 'Ripasso',
	notes: null,
	location: null,
	url: null,
	course: null,
	startDate: '2026-12-04',
	endDate: '2026-12-04',
	allDay: false,
	startTime: '17:00',
	endTime: '19:00',
	timeZone: 'Europe/Rome',
	rrule: null,
	exDates: [],
	seriesId: null,
	recurrenceDate: null,
	status: 'CONFIRMED',
	sequence: 0,
	createdAt: STAMP,
	updatedAt: STAMP,
	deletedAt: null
};

function withStudyCalendar(hidden: string[]): CalendarsState {
	return {
		folders: [],
		calendars: [
			{
				id: STUDY,
				kind: 'LOCAL',
				name: 'Studio',
				description: null,
				ownerId: null,
				origin: null,
				createdAt: STAMP,
				updatedAt: STAMP,
				deletedAt: null
			}
		],
		settings: hidden.map((id) => settings(id, false)),
		events: [study]
	};
}

function answerAll(lessons: CalendarEvent[]) {
	for (const month of ['2026-11', '2026-12', '2027-01']) {
		answers[`lessons:${month}`] = month === '2026-12' ? lessons : [];
	}
	answers.bookings = [];
	answers.deadlines = [];
	answers.appointments = [];
	answers.courses = [];
}

async function open() {
	const data = new CalendarData(() => '2026-12');
	await vi.waitFor(() => expect(data.primed).toBe(true));
	return data;
}

afterEach(() => {
	for (const key of Object.keys(answers)) delete answers[key];
	stored = [];
	store.loaded = false;
	store.state = { folders: [], calendars: [], settings: [], events: [] };
});

describe('CalendarData', () => {
	it('shows the user events, and leaves out the hidden calendars only from what it draws', async () => {
		answerAll([lesson('lesson_1')]);
		store.state = withStudyCalendar(['system:lesson']);
		store.loaded = true;
		const data = await open();

		const studyId = `user_${STUDY}_20261204`;
		expect(data.settled).toBe(true);
		expect(data.events.map(({ id }) => id)).toEqual([studyId]);
		expect(data.all.map(({ id }) => id)).toEqual(['lesson_1', studyId]);
		expect(data.byDay.has('2026-12-03')).toBe(false);

		// A link or a search result still opens the hidden lesson.
		expect(data.find('lesson_1')?.title).toBe('BASI DI DATI');
		expect(data.shows(data.find('lesson_1')!)).toBe(false);
		expect(data.shows(data.find(studyId)!)).toBe(true);

		store.state = withStudyCalendar([STUDY]);
		expect(data.events.map(({ id }) => id)).toEqual(['lesson_1']);
		expect(data.find(studyId)?.title).toBe('Ripasso');
	});

	it('waits for the user calendars before it settles, so it never resolves too early', async () => {
		answerAll([lesson('lesson_1')]);
		const data = await open();
		expect(data.hydrated).toBe(true);
		expect(data.settled).toBe(false);
		expect(data.complete).toBe(false);

		store.state = withStudyCalendar([]);
		store.loaded = true;
		expect(data.settled).toBe(true);
		expect(data.complete).toBe(true);
	});

	it('keeps hidden calendars out of the first paint from storage too', async () => {
		answerAll([lesson('lesson_1')]);
		stored = [lesson('lesson_1'), lesson('lesson_2', '2026-12-04')];
		store.state = withStudyCalendar(['system:lesson']);
		const data = await open();
		expect(data.settled).toBe(false);
		expect(data.events).toEqual([]);
	});
});
