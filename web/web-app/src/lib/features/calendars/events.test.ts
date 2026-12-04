import { describe, expect, it, vi } from 'vitest';
import type { UserEvent } from '#lib/features/calendar/model.ts';
import { calendarCatalog } from './catalog.ts';
import type { CalendarsManager } from './manager.svelte.ts';
import type { UserCalendar, UserEventSeries } from './model.ts';
import { occurrenceId } from './occurrences.ts';
import type { EventDraft } from './records.ts';

/*
 * The editor's state and the actions on an event, over a fake store. Vitest runs Svelte's server
 * build, where a derived is worked out again on each read.
 */

const saveCalendarFile = vi.fn();
vi.mock('#lib/ui/files.ts', () => ({ saveCalendarFile }));
vi.mock('#lib/ui/toast.svelte.ts', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { EventActions, EventEditing } = await import('./events.svelte.ts');

const STAMP = '2026-11-01T10:00:00.000Z';
const STUDY = '0b7c4f1e-2d3a-4b5c-8d9e-0f1a2b3c4d5e';
const SHARED = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const SERIES = '5f1d2c3b-4a59-4e6f-8a7b-9c0d1e2f3a4b';

const calendar = (id: string, kind: string): UserCalendar => ({
	id,
	kind,
	name: kind === 'LOCAL' ? 'Studio' : 'Condiviso',
	description: null,
	ownerId: null,
	origin: null,
	createdAt: STAMP,
	updatedAt: STAMP,
	deletedAt: null
});

const weekly: UserEventSeries = {
	id: SERIES,
	calendarId: STUDY,
	uid: `${SERIES}@mybicocca`,
	title: 'Studio Algoritmi',
	notes: null,
	location: null,
	url: null,
	course: null,
	startDate: '2026-12-01',
	endDate: '2026-12-01',
	allDay: false,
	startTime: '17:00',
	endTime: '19:00',
	timeZone: 'Europe/Rome',
	rrule: 'FREQ=WEEKLY;BYDAY=TU',
	exDates: [],
	seriesId: null,
	recurrenceDate: null,
	status: 'CONFIRMED',
	sequence: 0,
	createdAt: STAMP,
	updatedAt: STAMP,
	deletedAt: null
};

function occurrence(date: string, fields: Partial<UserEvent> = {}): UserEvent {
	const id = occurrenceId(SERIES, date);
	return {
		id,
		source: 'user',
		date,
		start: 17 * 60,
		end: 19 * 60,
		title: 'Studio Algoritmi',
		shortLabel: null,
		location: null,
		cancelled: false,
		activityCode: null,
		calendarId: STUDY,
		calendarName: 'Studio',
		seriesId: SERIES,
		occurrenceId: id,
		allDay: false,
		recurring: true,
		continuesBefore: false,
		continuesAfter: false,
		firstDate: date,
		lastDate: date,
		startTime: '17:00',
		endTime: '19:00',
		notes: null,
		url: null,
		courseName: null,
		...fields
	};
}

function setup(calendars = [calendar(STUDY, 'LOCAL'), calendar(SHARED, 'SHARED')]) {
	const events = [weekly];
	const store = {
		state: { folders: [], calendars, settings: [], events },
		events,
		saveEvents: vi.fn(async (drafts: readonly EventDraft[]) =>
			drafts.map((draft) => ({ ...weekly, ...draft }) as UserEventSeries)
		),
		deleteEvents: vi.fn(async () => {}),
		createCalendar: vi.fn(async ({ name }: { name: string }) => ({
			...calendar('11111111-2222-4333-8444-555555555555', 'LOCAL'),
			name
		}))
	};
	const manager = {
		store,
		catalog: calendarCatalog(store.state)
	} as unknown as CalendarsManager;
	const hooks = {
		now: () => ({ date: '2026-12-04', minutes: 10 * 60 + 15 }),
		saved: vi.fn(),
		deleted: vi.fn()
	};
	return { store, hooks, actions: new EventActions(manager, hooks) };
}

describe('EventActions', () => {
	it('opens a new event at the next hour in the calendar last used', () => {
		const { actions } = setup();
		actions.create('2026-12-04');
		expect(actions.open).toBe(true);
		expect(actions.editing?.form).toMatchObject({
			calendarId: STUDY,
			startTime: '11:00',
			endTime: '12:00'
		});
		expect(actions.calendars.map((entry) => entry.id)).toEqual([STUDY]);
	});

	it('asks which occurrences before editing a repeating event', () => {
		const { actions } = setup();
		actions.edit(occurrence('2026-12-08'));
		expect([actions.asking, actions.open, actions.scope]).toEqual([true, false, 'only']);
		void actions.answer();
		expect(actions.open).toBe(true);
		expect(actions.editing?.target).toMatchObject({ kind: 'occurrence', slotDate: '2026-12-08' });

		actions.scope = 'all';
		void actions.answer();
		expect(actions.editing?.target).toMatchObject({ kind: 'series' });
	});

	it('leaves the events of calendars it cannot change alone', () => {
		const { actions } = setup();
		const shared = occurrence('2026-12-08', { calendarId: SHARED });
		expect(actions.canEdit(shared)).toBe(false);
		actions.edit(shared);
		actions.askDelete(shared);
		expect([actions.open, actions.asking]).toEqual([false, false]);
	});

	it('deletes one day of a series, then closes its details', async () => {
		const { actions, store, hooks } = setup();
		actions.askDelete(occurrence('2026-12-08'));
		await actions.answer();
		expect(store.saveEvents).toHaveBeenCalledWith([
			expect.objectContaining({ id: SERIES, exDates: ['2026-12-08'] })
		]);
		expect(store.deleteEvents).not.toHaveBeenCalled();
		expect(hooks.deleted).toHaveBeenCalled();

		actions.askDelete(occurrence('2026-12-15'));
		actions.scope = 'all';
		await actions.answer();
		expect(store.deleteEvents).toHaveBeenCalledWith([SERIES]);
	});

	it('saves, closes the editor and shows the occurrence it was opened from', async () => {
		const { actions, hooks } = setup();
		actions.edit(occurrence('2026-12-08'));
		actions.scope = 'all';
		await actions.answer();
		actions.editing!.form.title = 'Ripasso';
		await actions.save();
		expect(actions.open).toBe(false);
		expect(hooks.saved).toHaveBeenCalledWith('2026-12-08', occurrenceId(SERIES, '2026-12-08'));

		actions.edit(occurrence('2026-12-08'));
		actions.scope = 'all';
		await actions.answer();
		actions.editing!.setStart('2026-11-26', '17:00');
		await actions.save();
		expect(hooks.saved).toHaveBeenLastCalledWith('2026-12-10', occurrenceId(SERIES, '2026-12-10'));
	});

	it('exports the series as an .ics file named after it', () => {
		const { actions } = setup();
		actions.exportIcs(occurrence('2026-12-08'));
		const [text, name] = saveCalendarFile.mock.calls[0];
		expect(name).toBe('Studio Algoritmi');
		expect(text).toContain(`UID:${SERIES}@mybicocca`);
		expect(text).toContain('RRULE:FREQ=WEEKLY;BYDAY=TU');
	});

	it('duplicates into a calendar that takes events', () => {
		const { actions } = setup();
		actions.duplicate(occurrence('2026-12-08'));
		expect(actions.editing?.target).toEqual({ kind: 'new' });
		expect(actions.editing?.form).toMatchObject({ startDate: '2026-12-08', calendarId: STUDY });
		expect(actions.editing?.idle).toBe(false);
	});
});

describe('EventEditing', () => {
	it('creates the Personale calendar for the first event', async () => {
		const { store } = setup([]);
		const editing = new EventEditing(
			{ kind: 'new' },
			{
				title: 'Palestra',
				calendarId: '',
				allDay: false,
				startDate: '2026-12-04',
				startTime: '19:00',
				endDate: '2026-12-04',
				endTime: '20:30',
				repeat: 'none',
				weekdays: ['FR'],
				ends: 'never',
				until: '2027-01-03',
				count: '10',
				custom: null,
				course: null,
				location: '',
				notes: ''
			}
		);
		store.saveEvents.mockRejectedValueOnce(new Error('quota'));
		await expect(editing.save(store, 'Personale')).rejects.toThrow('quota');
		const saved = await editing.save(store, 'Personale');
		expect(store.createCalendar).toHaveBeenCalledOnce();
		expect(store.createCalendar).toHaveBeenCalledWith({ name: 'Personale' });
		expect(saved?.[0].calendarId).toBe('11111111-2222-4333-8444-555555555555');
	});

	it('refuses to save a form with problems, and stays dirty until saved', async () => {
		const { actions, store } = setup();
		actions.edit(occurrence('2026-12-08', { recurring: false }));
		const editing = actions.editing!;
		expect([editing.dirty, editing.idle]).toEqual([false, true]);
		editing.form.title = '';
		expect(editing.dirty).toBe(true);
		expect(await editing.save(store, 'Personale')).toBeNull();
		expect(editing.tried).toBe(true);
		expect(editing.problems.title).toBe('required');
		expect(store.saveEvents).not.toHaveBeenCalled();
	});

	it('moves the end with the start', () => {
		const { actions } = setup();
		actions.create('2026-12-04', 9 * 60);
		actions.editing!.setStart('2026-12-04', '14:30');
		expect(actions.editing!.form).toMatchObject({ startTime: '14:30', endTime: '15:30' });
	});
});
